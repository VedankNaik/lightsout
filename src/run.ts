import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { runAgent } from "./agent.ts";
import type { Target } from "./config.ts";
import { deliver, prBody } from "./delivery.ts";
import { gateWithRepairs, runCommands } from "./gate.ts";
import { git } from "./git.ts";
import { commentOnIssue, commentOnWorkItem, issueOf, loadTask, outcomeComment, workItemOf } from "./intake.ts";
import { parseResult } from "./result.ts";
import { addWorktree, baseRef } from "./worktree.ts";

export type Outcome = "committed" | "no-changes" | "failed" | "stopped";

export function slugOf(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}

const promptFor = (task: string, instructions: string) => `You are working unattended on one Task in this repository. Nobody will answer questions: decide open points yourself and mention each decision in your final message.

## Task

${task}
${instructions ? `\n## Project instructions\n\n${instructions}\n` : ""}
## Rules

- Work only in this repository.
- Commit your work in small commits with clear messages. Never push.
- Your last message must be only this JSON object, nothing else:
  {"summary": "what you did", "assumptions": [{"point": "the open point", "assumed": "what you assumed", "why": "why", "risk": "low" | "high"}], "question": "only if you cannot go on"}
  List every decision you took on an open point as an assumption (use [] if none). Set "question" only if you cannot continue; the Run then stops. Without a valid JSON result the Run stops.
`;

// git worktree remove fails on Windows inside pnpm's node_modules ("Directory not empty"), so Node deletes it.
function removeWorktree(repo: string, worktree: string): boolean {
  try {
    rmSync(worktree, { recursive: true, force: true, maxRetries: 3 });
    git(repo, ["worktree", "prune"]);
    return true;
  } catch {
    return false;
  }
}

/** One Task end to end: intake, worktree, Setup, agent Run, Gate with repairs, Delivery, ledger line. */
export function run(targetName: string, target: Target, ref: string, home = join(homedir(), ".lightsout")) {
  const task = loadTask(target.intake, ref, target.path);
  const issue = issueOf(task);
  const workItem = workItemOf(task);
  const id = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const branch = `lightsout/${id}-${slugOf(task.title)}`;
  const runDir = join(home, "runs", targetName, id);
  const worktree = join(home, "worktrees", targetName, id);
  mkdirSync(runDir, { recursive: true });

  const from = baseRef(target.path, target.base);
  addWorktree(target.path, worktree, branch, from);
  const finish = (outcome: Outcome, reason: string, costUsd = 0, parsed?: ReturnType<typeof parseResult>, removed = false, pr?: string) => {
    const record: Record<string, unknown> & { outcome: Outcome } = { at: new Date().toISOString(), target: targetName, task: task.title, taskId: task.id, branch, outcome, reason, pr, summary: parsed?.result?.summary, assumptions: parsed?.result?.assumptions, costUsd, run: runDir, worktree: removed ? undefined : worktree };
    if (issue || workItem) {
      try {
        const text = outcomeComment({ outcome, reason, pr, branch });
        if (issue) commentOnIssue(target.path, issue, text);
        else commentOnWorkItem(target.path, workItem!, text);
      } catch (e) {
        record.commentError = ((e as { stderr?: string }).stderr || (e as Error).message).trim();
      }
    }
    appendFileSync(join(home, "ledger.jsonl"), `${JSON.stringify(record)}\n`);
    return record;
  };
  const setup = runCommands(worktree, target.setup);
  writeFileSync(join(runDir, "setup.log"), setup.output);
  if (!setup.ok) return finish("failed", "setup failed, see setup.log");

  const prompt = promptFor(task.body, target.instructions);
  writeFileSync(join(runDir, "prompt.md"), prompt);

  const agentOpts = {
    cwd: worktree,
    prompt,
    model: target.model,
    maxTurns: target.caps.maxTurns,
    maxBudgetUsd: target.caps.maxBudgetUsd,
    timeoutMs: target.caps.wallMinutes * 60_000,
  };
  const agent = runAgent(agentOpts);
  writeFileSync(join(runDir, "agent.json"), agent.stdout);
  writeFileSync(join(runDir, "agent.err"), agent.stderr);

  let outcome: Outcome = "failed";
  let costUsd = agent.costUsd;
  let reason = agent.reason;
  let removed = false;
  let pr: string | undefined;
  const parsed = agent.ok ? parseResult(agent.text) : undefined;
  if (parsed?.result) writeFileSync(join(runDir, "assumptions.json"), JSON.stringify(parsed.result.assumptions, null, 2));
  if (parsed?.reason) {
    // No valid result or a question: stop and keep the worktree, nothing is committed for the agent.
    outcome = "stopped";
    reason = parsed.reason;
  } else if (agent.ok) {
    // The Gate decides, not the agent's claim; a Gate that still fails after the repair rounds delivers nothing.
    const gate = gateWithRepairs({
      cwd: worktree,
      base: target.base,
      gate: target.gate,
      rounds: target.caps.repairRounds,
      sessionId: agent.sessionId,
      repair: (p, resume) => runAgent({ ...agentOpts, prompt: p, resume }),
    });
    costUsd += gate.costUsd;
    writeFileSync(join(runDir, "gate.log"), gate.output);
    if (!gate.ok) return finish("failed", gate.reason, costUsd, parsed);
    if (git(worktree, ["status", "--porcelain"])) {
      git(worktree, ["add", "-A"]);
      git(worktree, ["commit", "-q", "-m", `Commit what the agent left uncommitted\n\nlightsout run ${id}`]);
    }
    outcome = Number(git(worktree, ["rev-list", "--count", `${from}..HEAD`])) > 0 ? "committed" : "no-changes";
    if (outcome === "committed" && target.delivery !== "commit") {
      try {
        pr = deliver({ delivery: target.delivery, repo: target.path, worktree, branch, base: target.base, task: task.title, workItem, body: prBody(parsed?.result?.summary ?? "", parsed?.result?.assumptions ?? [], gate.output) + (issue ? `\nCloses #${issue}\n` : "") });
      } catch (e) {
        const err = e as { stderr?: string; message: string };
        return finish("failed", `delivery failed: ${(err.stderr || err.message).trim()}`, costUsd, parsed);
      }
    }
    // Delivered: the branch keeps the work, so the worktree can go. Any other outcome keeps it to inspect.
    if (outcome === "committed") removed = removeWorktree(target.path, worktree);
  }

  return finish(outcome, reason, costUsd, parsed, removed, pr);
}
