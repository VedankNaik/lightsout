import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { withTargetLock } from "./lock.ts";
import { evidenceDir, publishScreenshots } from "./evidence.ts";
import { homedir, hostname } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { readOutput, runAgent, type AgentRun } from "./agent.ts";
import { commandLimitMs, stageSettings, type Target } from "./config.ts";
import { deliver, isAzureRemote, mergePr, prBody, prChecks, prState, readyPr } from "./delivery.ts";
import { tidyFiles } from "./tidy.ts";
import { gateWithRepairs, runCommands, timeoutReason } from "./gate.ts";
import { mutationRun, mutationSection } from "./mutate.ts";
import { freshCheck, freshRepairPrompt, freshStopReason, privateRepairPrompt, privateStopReason } from "./fresh.ts";
import { fingerprintDiff, git, gitCodeFingerprint, gitOk } from "./git.ts";
import { blockersOf, fetchComments, isApproval, issueOf, issueState, listIssues, loadTask,planComment, postStatus, noteComment, questionComment, repliesAfterQuestion, statusComment, workItemOf } from "./intake.ts";
import { humanOnlyFiles, mergeHoldReason, parseNameStatus } from "./hold.ts";
import { appendActivity, readFeed } from "./activity.ts";
import { ping, pingText } from "./notify.ts";
import { mergeCommitOf, pausePickup, pickupPausedReason, runAfterMerge } from "./after-merge.ts";
import { newSealMarker, stripSealMarker, withSealMarker } from "./sealmark.ts";
import { HeldReview, heldReviewJsonSchema, parseResult, resultJsonSchema, SealFiles, type HeldReviewResult, sealFilesJsonSchema } from "./result.ts";
import { allAssumptions, bookDay, listTasks, localDay, spentOnDay, saveTask, timedStage, stopInterrupted, unreadableRecords, type State, type TaskRecord } from "./task.ts";
import { fetchBase, mergeBase, msg, refSha, unresolvedAfterRepair } from "./sync.ts";
import { addWorktree, baseRef } from "./worktree.ts";
import { commandsSection } from "./commands.ts";
import { reviewRevision } from "./review.ts";
import { openBlockers, type Task } from "./intake.ts";

export type Outcome = "committed" | "no-changes" | "failed" | "stopped" | "waiting";

export function slugOf(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}

const promptFor = (task: string, instructions: string, contract = true) => `You are working unattended on one Task in this repository. Nobody will answer questions: decide open points yourself and mention each decision in your final message.

## Task

${task}
${instructions ? `\n## Project instructions\n\n${instructions}\n` : ""}${contract ? CONTRACT : ""}`;

const CONTRACT = `
## Rules

- Work only in this repository.
- Commit your work in small commits with clear messages. Never push.
- Files named \`*.sealed.*\` are reserved for lightsout's sealed tests: never create, edit or delete one. Name your own tests differently (for example \`<feature>.test.ts\`).
- Your last message must be only this JSON object, nothing else:
  {"summary": "what you did", "assumptions": [{"point": "the open point", "assumed": "what you assumed", "why": "why", "risk": "low" | "high"}], "question": {"text": "only if you cannot go on", "risk": "low" | "high", "default": "the answer you recommend"}}
  List every decision you took on an open point as an assumption (use [] if none). Set "question" only if you cannot continue; the Run then waits for a reply. Give the question's risk ("low" only if a wrong guess is cheap to undo) and your recommended default; if nobody answers in time, a low-risk question goes ahead with its default, a high-risk one keeps waiting. Without a valid JSON result the Run stops.
`;

/** Claude Code deletes old session transcripts; resuming one then exits 1 with this on stderr. */
const sessionGone = (run: AgentRun) => !run.ok && run.stderr.includes("No conversation found");

/** A build prompt that stands alone when the session it would resume is gone. */
const freshPrompt = (rec: TaskRecord, instructions: string) => `${promptFor(rec.task.body, instructions, false)}
## Earlier

This Task was started before; the session that held that work is gone. The worktree still holds the earlier commits: look at \`git log\` and the diff against ${rec.base} before carrying on.
${rec.approvedPlan ? `\nThe approved plan:\n\n${rec.approvedPlan}\n` : ""}${rec.askedQuestion ? `\nThe question that was asked:\n\n${rec.askedQuestion}\n` : ""}
${replyText(rec)}
Continue the Task from there.
${CONTRACT}`;

const replyText = (rec: TaskRecord): string =>
  rec.replyKind === "answer" ? `Your question was answered:\n\n${rec.reply}\n`
  : rec.reply ?? "";

/** The one place the sealed command line is built from the target's `run` template. */
export function sealedCommand(run: string, paths: string[]): string {
  return run.replaceAll("{files}", paths.map((p) => `"${p}"`).join(" "));
}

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

const sealPrompt = (task: string, instructions: string, sealer: string) => `You are working unattended on one Task in this repository, in a scratch checkout of the code as it is before the Task. Nobody will answer questions.

## Task

${task}
${sealer ? `\n## How sealed tests are written here\n\n${sealer}\n` : ""}
## Now

Write acceptance tests for exactly what the Task asks, in this repository's test style. Write no implementation and change nothing else. The tests must fail now, because the Task is not done yet.

Check each file against this list:

- Each thing the Task asks for has a case that fails now because that behaviour is missing, not because of a missing import, a typo or a wrong path.
- A clean control: an ordinary input that must keep its current result, so a build that breaks or flags everything fails.
- Realistic input, not a toy that a hard-coded answer would pass.
- The worst wrong answer, such as a false pass, has its own case, with exact values worked out by hand.
- A comment at the top of each file says what these tests do not cover.
${instructions ? `\n## Project instructions\n\n${instructions}\n` : ""}
Your last message must be only this JSON object, nothing else, listing the test files you wrote as paths relative to the repository root:
  { "files": ["relative/path.test.ts"] }
`;

const gateOn = (t: Target) => t.gate.some((c) => c.trim() !== "");
/** "The Gate and sealed tests passed on the retry", naming only the checks that are configured. */
export function checksPassed(t: Target, hasSealed: boolean, where: string): string {
  const names = [gateOn(t) ? "Gate" : "", hasSealed ? "sealed tests" : ""].filter(Boolean);
  if (!names.length) return "No checks were configured for this Task, so nothing was verified";
  return `The ${names.join(" and ")} passed ${where}`;
}
/** The PR sentence about the fresh run in a clean checkout, built from the checks that ran there. */
export function freshSentence(t: Target, hasSealed: boolean): string {
  const names = [gateOn(t) ? "Gate" : "", hasSealed ? "sealed tests" : ""].filter(Boolean);
  const again = t.setup.some((c) => c.trim() !== "") ? " (setup run again there)" : "";
  const priv = t.privateCheck ? "the private check accepted the change" : "";
  const checks = names.length ? `The ${names.join(" and ")} also passed in a clean checkout of the committed HEAD${again}` : "";
  if (checks) return checks + (priv ? `, and ${priv}` : "") + ".";
  return priv ? `In a clean checkout of the committed HEAD${again}, ${priv}.` : `No checks ran in a clean checkout of the committed HEAD${again}.`;
}

/** The seal state: sealed tests written by a separate agent in a scratch worktree at the base ref. Returns the reason to stop, or "" when `rec.sealed` is saved. The scratch worktree is always removed. */
function seal(rec: TaskRecord, target: Target, home: string, deps: Deps, agentOpts: Parameters<Deps["agent"]>[0]): string {
  const sealed = target.sealed!;
  const scratch = join(home, "worktrees", rec.target, `${rec.runId}-seal`);
  try {
    git(target.path, ["worktree", "add", "-q", "--detach", scratch, rec.base]);
    const limit = commandLimitMs(target.caps);
    const setup = runCommands(scratch, target.setup, { passEnv: target.passEnv, timeoutMs: limit });
    writeFileSync(join(rec.runDir, "sealed.log"), setup.output);
    if (setup.timedOut !== undefined) return timeoutReason("setup", setup.timedOut, limit);
    if (!setup.ok) return "setup failed in the sealed scratch worktree, see sealed.log";
    const prompt = sealPrompt(rec.task.body, target.instructions, sealed.instructions ?? "");
    writeFileSync(join(rec.runDir, "seal-prompt.md"), prompt);
    const agent = deps.agent({ ...agentOpts, cwd: scratch, prompt, jsonSchema: sealFilesJsonSchema }); // a fresh session; its id is not kept
    writeFileSync(join(rec.runDir, "seal-agent.json"), agent.stdout);
    if (!agent.ok) return agent.reason;
    const text = agent.text;
    let files: string[];
    try {
      files = SealFiles.parse(JSON.parse(text!.slice(text!.indexOf("{"), text!.lastIndexOf("}") + 1))).files;
    } catch {
      return "sealer returned no valid { files } result";
    }
    const out: { path: string; sha256: string }[] = [];
    const marker = newSealMarker();
    for (const f of files) {
      const abs = resolve(scratch, f);
      const rel = relative(scratch, abs);
      if (rel.startsWith("..") || isAbsolute(rel) || !existsSync(abs) || !statSync(abs).isFile()) return `sealer listed a file that is not in the repository: ${f}`;
      const dest = join(rec.runDir, "sealed", rel);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, withSealMarker(readFileSync(abs), marker));
      out.push({ path: rel.replaceAll("\\", "/"), sha256: createHash("sha256").update(readFileSync(abs)).digest("hex") });
    }
    const run = runCommands(scratch, [sealedCommand(sealed.run, out.map((f) => f.path))], { passEnv: target.passEnv, timeoutMs: limit });
    writeFileSync(join(rec.runDir, "sealed.log"), run.output);
    if (run.timedOut !== undefined) return timeoutReason("sealed test", run.timedOut, limit);
    if (run.ok) return "sealed tests pass before any change, so they test nothing";
    rec.sealed = out;
    rec.sealMarker = marker;
    return "";
  } finally {
    removeWorktree(target.path, scratch);
  }
}

const tailOf = (file: string, n = 4000) => {
  try { return readFileSync(file, "utf8").trim().slice(-n); } catch { return ""; }
};

/** ADR 0016: the reviewer sees the Task, the hold reason, the diff and the check output, never the builder's summary, assumptions or session. */
export const reviewPrompt = (task: string, reason: string, diff: string, checks: { gate: string; sealed: string; fresh: string }) => `You are reviewing a pull request that a software factory built unattended. Auto-merge was held for a second look: ${reason}. Nobody will answer questions.

## Task the change was meant to do

${task}

## Why the merge was held

${reason}

## Diff (base..head)

${diff.length > 150_000 ? `${diff.slice(0, 150_000)}\n[diff cut here; the full change is checked out in the current directory]` : diff}

## Check output (tail)

Gate:
${checks.gate || "(none)"}

Sealed tests:
${checks.sealed || "(none)"}

Private check and final fresh-checkout run:
${checks.fresh || "(none)"}

## Now

The PR head is checked out in the current directory (detached, read only: change nothing). Decide whether this change does what the Task asks, and whether the risky part named in the hold reason is safe: no broken or unneeded dependency, no weakened or removed test without cause, no change to safety-critical files beyond what the Task needs, no unrelated edits.

Your last message must be only this JSON object, nothing else:
  { "verdict": "approve" | "concerns", "notes": "short reasons, and each concern if any" }
Use "approve" only when you would merge it yourself.
`;

/** The reviewer for a held PR in a scratch detached checkout of its head. Returns the verdict, or undefined when the call failed or its result was invalid. */
function reviewHeld(rec: TaskRecord, target: Target, home: string, deps: Deps, agentOpts: Parameters<Deps["agent"]>[0], reason: string, diff: string): HeldReviewResult | undefined {
  const scratch = join(home, "worktrees", rec.target, `${rec.runId}-review`);
  try {
    git(target.path, ["worktree", "add", "-q", "--detach", scratch, rec.head!]);
    const prompt = reviewPrompt(rec.task.body, reason, diff, { gate: tailOf(join(rec.runDir, "gate.log")), sealed: tailOf(join(rec.runDir, "sealed.log")), fresh: tailOf(join(rec.runDir, "fresh.log")) });
    writeFileSync(join(rec.runDir, "review-prompt.md"), prompt);
    const a = deps.agent({ ...agentOpts, cwd: scratch, prompt, resume: undefined, plan: undefined, jsonSchema: heldReviewJsonSchema });
    writeFileSync(join(rec.runDir, "review-agent.json"), a.stdout);
    if (!a.ok) return undefined;
    const text = a.text ?? "";
    return HeldReview.parse(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
  } catch {
    return undefined;
  } finally {
    removeWorktree(target.path, scratch);
  }
}

/** The parts of a Run that reach outside: the agent, the Gate, Delivery and the ticket comment. Tests swap them. */
export type Deps = { agent: typeof runAgent; gate: typeof gateWithRepairs; deliver: typeof deliver; merge: typeof mergePr; ready?: typeof readyPr; state?: typeof prState; checks?: typeof prChecks; post: typeof postStatus; comments: typeof fetchComments; ping: typeof ping; load: typeof loadTask; issues: typeof listIssues; issueState: typeof issueState; blockers?: typeof openBlockers; afterMerge?: typeof runAfterMerge; mergeCommit?: typeof mergeCommitOf };
const realDeps: Deps = { agent: runAgent, gate: gateWithRepairs, deliver, merge: mergePr, ready: readyPr, state: prState, checks: prChecks, post: postStatus, comments: fetchComments, ping, load: loadTask, issues: listIssues, issueState };

const inFlight = new Set<Promise<void>>();
/** Wait for pings still on their way. The CLI calls this once before it exits; the run flow never does. */
export const flushPings = () => Promise.race([Promise.allSettled([...inFlight]), new Promise((r) => setTimeout(r, 10_000).unref())]);

/** Ping in the background; a failure is recorded on the record, like a failed comment, and never stops the Task. */
function sendPing(rec: TaskRecord, state: State, o: { home: string; target: Target; deps: Deps }) {
  if (!o.target.notify.some((c) => (c.on as string[]).includes(state))) return;
  const fail = (e: unknown) => {
    rec.pingError = (e as Error).message ?? String(e);
    saveTask(rec, o.home);
    appendActivity(o.home, rec.target, `${rec.task.source} ${rec.runId} ping failed: ${rec.pingError}`);
  };
  log(o.home, rec, `ping: ${state}`);
  try {
    const link = rec.pr ?? rec.task.url;
    const p: Promise<void> = Promise.resolve(o.deps.ping(o.target.notify, state, pingText(rec, state, link), link)).then((errs) => {
      if (errs?.length) fail(new Error(errs.join("; ")));
    }, fail);
    inFlight.add(p);
    void p.finally(() => inFlight.delete(p));
  } catch (e) {
    fail(e);
  }
}

/** Move to a state, save the record, and keep the ticket's status comment current. A failed comment is recorded, never fatal. */
function setState(rec: TaskRecord, state: State, o: { home: string; target: Target; deps: Deps }, patch: Partial<TaskRecord> = {}) {
  Object.assign(rec, patch, { state });
  const active = state !== "waiting" && state !== "done" && state !== "stopped";
  rec.pid = active ? process.pid : undefined;
  rec.host = active ? hostname() : undefined;
  rec.history.push({ state, at: new Date().toISOString() });
  log(o.home, rec, `-> ${state}${patch.reason ? `: ${patch.reason}` : ""}`);
  if (!rec.bench && /^(github|azure-boards):/.test(rec.task.source)) {
    try {
      rec.statusCommentId = o.deps.post(o.target.path, rec.task.source, statusComment(state, rec), rec.statusCommentId) ?? rec.statusCommentId;
    } catch (e) {
      rec.commentError = msg(e);
    }
  }
  if (!rec.bench) sendPing(rec, state, o);
  saveTask(rec, o.home);
}

/** Where a builder's file at a sealed test's path moves to: `.sealed.` becomes `.builder.`, then `.builder-2.` if taken. */
export function builderName(path: string, taken: (p: string) => boolean): string {
  const make = (tag: string) => (/\.sealed\./.test(path) ? path.replace(/\.sealed\./, `.${tag}.`) : path.replace(/(\.[^./\\]+)?$/, (ext) => `.${tag}${ext}`));
  let to = make("builder");
  for (let n = 2; taken(to); n++) to = make(`builder-${n}`);
  return to;
}

export const SEALED_COMMIT = "Add sealed acceptance tests";

/** If HEAD is the sealed commit, drop it. */
function dropSealedCommit(worktree: string) {
  if (git(worktree, ["log", "-1", "--format=%s"]) === SEALED_COMMIT) git(worktree, ["reset", "-q", "--hard", "HEAD~1"]);
}

/** An Activity of a Run: printed, and added to the Target's feed. */
function log(home: string, rec: TaskRecord, text: string) {
  console.log(`[${new Date().toTimeString().slice(0, 8)}] ${rec.task.source} ${rec.runId} ${text}`);
  if (!rec.bench) appendActivity(home, rec.target, `${rec.task.source} ${rec.runId} ${text}`);
}

/** An error outside a Run's states: printed, and added to the Target's feed. On stdout: a scheduled fire sends stderr to the feed too, which would log it twice. */
function warn(home: string, target: string, text: string) {
  console.log(text);
  appendActivity(home, target, text);
}

/** What the PR body says about the sync with the base. */
function syncNotes(rec: TaskRecord): string {
  const parts: string[] = [];
  if (rec.syncError) parts.push(`not synced with the base: ${rec.syncError}`);
  if (rec.renamedFiles?.length) parts.push(`The build had its own files at sealed test paths; lightsout renamed them:\n\n${rec.renamedFiles.map((r) => `- \`${r.from}\` → \`${r.to}\``).join("\n")}`);
  if (rec.resolvedFiles?.length) parts.push(`The agent resolved merge conflicts with the base in:\n\n${rec.resolvedFiles.map((f) => `- \`${f}\``).join("\n")}`);
  return parts.length ? `## Sync with the base\n\n${parts.join("\n\n")}\n\n` : "";
}

const conflictPrompt = (base: string, files: string[]) => `lightsout merged the current ${base} into your branch and the merge conflicts. The merge is in progress in the worktree. Resolve the conflicts in these files, keeping both sides' intent (the Task's changes and what ${base} gained), then stage them and commit the merge. Leave no conflict markers. End with the same JSON result as before.

${files.map((f) => `- ${f}`).join("\n")}
`;

/**
 * ADR 0014: fetch and merge the Target's base into the Task branch at the start of verify. A conflict starts repair rounds
 * (counted against caps.repairRounds); conflicts left unresolved stop the Task. A failed fetch is recorded, never fatal.
 * Records the base commit merged in `rec.syncedBase`. Returns the reason to stop, or "" and the repair rounds used.
 */
function syncWithBase(home: string, rec: TaskRecord, target: Target, worktree: string, deps: Deps, repair: (prompt: string) => AgentRun, commitLeft: () => void): { reason: string; rounds: number } {
  const fail = (reason: string) => ({ reason, rounds: 0 });
  rec.syncError = fetchBase(worktree) || undefined;
  if (rec.syncError) log(home, rec, `verify: not synced with ${target.base}: ${rec.syncError}`);
  let sha: string;
  try {
    sha = refSha(worktree, rec.base);
  } catch (e) {
    rec.syncError ||= `base ${rec.base} not found: ${(e as Error).message}`;
    return { reason: "", rounds: 0 };
  }
  if (sha === rec.syncedBase) return { reason: "", rounds: 0 };
  commitLeft();
  const m = mergeBase(worktree, sha, target.base);
  if (m.kind === "error") {
    rec.syncError = m.error;
    log(home, rec, `verify: not synced with ${target.base}: ${m.error}`);
    return { reason: "", rounds: 0 };
  }
  let rounds = 0;
  if (m.kind === "conflict") {
    let left = m.files;
    while (left.length && rounds < target.caps.repairRounds && rec.sessionId) {
      rounds++;
      const a = repair(conflictPrompt(target.base, left));
      if (!a.ok) return fail(`merge conflict repair round ${rounds}: ${a.reason}`);
      rec.sessionId = a.sessionId ?? rec.sessionId;
      left = unresolvedAfterRepair(worktree, sha, left);
    }
    if (left.length) {
      gitOk(worktree, ["merge", "--abort"]);
      const why = !rec.sessionId ? "the agent has no session to resume" : rounds ? "still unresolved after the repair rounds" : "no repair rounds allowed";
      return fail(`merging ${target.base} into the Task conflicts and ${why}: ${left.join(", ")}`);
    }
    rec.resolvedFiles = [...new Set([...(rec.resolvedFiles ?? []), ...m.files])];
    log(home, rec, `verify: resolved conflicts in ${m.files.join(", ")}`);
  } else if (m.kind === "merged") {
    log(home, rec, `verify: synced with ${target.base} (${m.commits} commit${m.commits === 1 ? "" : "s"})`);
  }
  rec.syncedBase = sha;
  return { reason: "", rounds };
}

/**
 * Copy the sealed tests in, check their hashes, run them, and take them out again so a repair round can't edit them.
 * A failing run starts repair rounds (counted against caps.repairRounds). Returns the reason to stop, or "".
 */
function runSealed(home: string, rec: TaskRecord, target: Target, worktree: string, runDir: string, base: string, deps: Deps, agentOpts: Parameters<Deps["agent"]>[0], keepResult: (a: AgentRun) => AgentRun, commitLeft: () => void): string {
  const files = rec.sealed!.map((f) => f.path);
  // Only what check() copied in is removed, never a file that was there before.
  let copied: string[] = [];
  const check = () => {
    copied = [];
    for (const f of rec.sealed!) {
      const dest = join(worktree, f.path);
      // A builder file at a sealed path is renamed and kept (x.sealed.test.ts -> x.builder.test.ts, then x.builder-2.test.ts).
      if (existsSync(dest) && createHash("sha256").update(readFileSync(dest)).digest("hex") === f.sha256) {
        // A leftover copy of the sealed test (a verify that was stopped before its cleanup): drop it, don't keep it as the builder's.
        if (git(worktree, ["ls-files", "--", f.path]).trim()) {
          git(worktree, ["rm", "-q", "-f", "--", f.path]);
          git(worktree, ["commit", "-q", "-m", `chore: remove a leftover copy of a sealed test\n\nlightsout run ${rec.runId}`, "--", f.path]);
        } else rmSync(dest, { force: true });
      } else if (existsSync(dest)) {
        const to = builderName(f.path, (p) => existsSync(join(worktree, p)) || rec.sealed!.some((s) => s.path === p));
        renameSync(dest, join(worktree, to));
        git(worktree, ["add", "-A", "--", f.path, to]);
        git(worktree, ["commit", "-q", "-m", `chore: rename the build's file at a sealed test's path\n\nlightsout run ${rec.runId}`, "--", f.path, to]);
        rec.renamedFiles = [...(rec.renamedFiles ?? []), { from: f.path, to }];
        saveTask(rec, home);
      }
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, stripSealMarker(readFileSync(join(runDir, "sealed", f.path))));
      copied.push(f.path);
      if (createHash("sha256").update(readFileSync(dest)).digest("hex") !== f.sha256) return { ok: false, output: "", reason: `sealed file changed since sealing: ${f.path}` };
    }
    const limit = commandLimitMs(target.caps);
    const run = runCommands(worktree, [sealedCommand(target.sealed!.run, files)], { passEnv: target.passEnv, timeoutMs: limit });
    writeFileSync(join(runDir, "sealed.log"), run.output);
    return { ...run, reason: run.timedOut !== undefined ? timeoutReason("sealed test", run.timedOut, limit) : "" };
  };
  const remove = () => copied.forEach((f) => rmSync(join(worktree, f), { force: true }));
  let sealedRun = check();
  remove();
  for (let round = 1; !sealedRun.ok && !sealedRun.reason; round++) {
    if (round > target.caps.repairRounds || !rec.sessionId) { sealedRun.reason = "sealed tests still failing after the repair rounds"; break; }
    const prompt = `lightsout ran sealed acceptance tests after you finished and they failed. You can't see the tests; fix the code so they pass. Files named \`*.sealed.*\` are reserved for lightsout's sealed tests: never create, edit or delete one. Commit, and end with the same JSON result as before.\n\n${sealedRun.output.slice(-20_000)}`;
    const a = keepResult(deps.agent({ ...agentOpts, prompt, resume: rec.sessionId, jsonSchema: resultJsonSchema }));
    if (!a.ok) { sealedRun.reason = `sealed repair round ${round}: ${a.reason}`; break; }
    rec.sessionId = a.sessionId ?? rec.sessionId;
    commitLeft();
    const g = deps.gate({ cwd: worktree, base, gate: target.gate, timeoutMs: commandLimitMs(target.caps), rounds: 0, sessionId: rec.sessionId, repair: () => a });
    writeFileSync(join(runDir, "gate.log"), g.output);
    if (!g.ok) { sealedRun.reason = g.reason; break; }
    commitLeft();
    sealedRun = check();
    remove();
  }
  return sealedRun.ok ? "" : sealedRun.reason;
}

function checkIssue(target: Target, task: Task, deps: Deps) {
  const n = Number(issueOf(task));
  if (target.github) {
    if (!n || (target.github.issues && !target.github.issues.includes(n))) throw new Error(`Issue #${n} is not allowed for this target`);
  } else if (!n) return;
  const open = openBlockersOf(target, task.body, n, deps);
  if (open.length) throw new Error(`Issue #${n} blocked by ${open.map(i => "#"+i).join(", ")}`);
}

/** Native dependency links of an issue. Kept behind one function so ticket providers can take it over (#171). */
function nativeBlockers(target: Target, n: number, deps: Deps): number[] {
  try {
    return (deps.blockers ?? openBlockers)(target.path, n);
  } catch (e) {
    if (target.github) throw e; // a Target set up for GitHub must be able to read the links
    return []; // otherwise the links are best effort: an unreadable answer must not stop every Task
  }
}

/** The open blockers of an issue: native dependency links and the ones named in its text. */
function openBlockersOf(target: Target, body: string, n: number, deps: Deps): number[] {
  const text = blockersOf(body).filter(i => deps.issueState(target.path, i) !== "CLOSED");
  return [...new Set([...nativeBlockers(target, n, deps), ...text])];
}

/** How long after delivery a PR's checks may take before the merge is given up. */
export const CHECKS_LIMIT_MINUTES = 60;

/** Run the Target's `afterMerge` command, once per Task. A failure is recorded, pinged on every channel and pauses pickup. Never throws. */
function runAfterMergeOnce(rec: TaskRecord, target: Target, home: string, deps: Deps): void {
  if (!target.afterMerge || rec.afterMerge || rec.bench) return;
  try {
    // The PR's merge commit from the host; failing that, the tip of the local base, which the merge just moved.
    let commit = (deps.mergeCommit ?? mergeCommitOf)(target.path, rec.pr!);
    if (!commit) {
      try {
        commit = refSha(target.path, target.base) || undefined;
      } catch {}
    }
    rec.afterMerge = (deps.afterMerge ?? runAfterMerge)(target.afterMerge, target.path, rec.pr!, commit);
  } catch (e) {
    rec.afterMerge = { ok: false, at: new Date().toISOString(), detail: msg(e) };
  }
  saveTask(rec, home);
  if (rec.afterMerge.ok) return void log(home, rec, "ship: afterMerge passed");
  log(home, rec, `ship: afterMerge failed: ${rec.afterMerge.detail}`);
  try {
    pausePickup(home, rec.target, `afterMerge failed for ${rec.task.title} (${rec.pr})`);
  } catch (e) {
    warn(home, rec.target, `could not pause pickup: ${msg(e)}`);
  }
  const text = `${rec.target}: the afterMerge command failed after ${rec.task.title} merged. Pickup is paused until: lightsout resume-pickup ${rec.target}\n${rec.pr}`;
  const channels = target.notify.map((c) => ({ ...c, on: ["stopped" as const] }));
  const fail = (e: unknown) => {
    rec.pingError = (e as Error).message ?? String(e);
    saveTask(rec, home);
    appendActivity(home, rec.target, `${rec.task.source} ${rec.runId} ping failed: ${rec.pingError}`);
  };
  try {
    const p: Promise<void> = Promise.resolve(deps.ping(channels, "stopped", text, rec.pr)).then((errs) => {
      if (errs?.length) fail(new Error(errs.join("; ")));
    }, fail);
    inFlight.add(p);
    void p.finally(() => inFlight.delete(p));
  } catch (e) {
    fail(e);
  }
}

/**
 * One attempt to merge a delivered PR whose checks may still be running (`rec.mergePending`). Merges when the checks pass;
 * leaves the PR open with `mergeError` when they fail or take too long; otherwise keeps `mergePending` so `watch` looks again.
 * The merge is pinned to the delivered commit, and the base is checked again, so a moved branch or base is refused.
 */
export function settleMerge(rec: TaskRecord, target: Target, home: string, deps: Deps, now: Date): void {
  const stop = (why: string) => {
    rec.mergePending = undefined;
    rec.mergeError = why;
    log(home, rec, `ship: not merged: ${why}`);
  };
  try {
    checkIssue(target, rec.task, deps);
    if (target.reviews && (fetchBase(target.path) || refSha(target.path, target.base) !== rec.review?.base)) throw new Error("Base changed after review");
    if (deps.ready || deps.merge === mergePr) (deps.ready ?? readyPr)(target.path, rec.pr!);
    const c = deps.checks ? deps.checks(target.path, rec.pr!) : deps.merge === mergePr ? prChecks(target.path, rec.pr!) : { state: "pass" as const }; // checks left out: read them for real, unless `merge` is a test double
    const late = now.getTime() - Date.parse(rec.mergePending?.since ?? "") > CHECKS_LIMIT_MINUTES * 60_000;
    if (c.state === "fail") return stop(`checks failed${c.detail ? `: ${c.detail}` : ""}`);
    if (c.state === "unknown") return stop(`checks cannot be read, so the PR is not auto-merged${c.detail ? `: ${c.detail}` : ""}`);
    if (c.state === "pending" || (c.state === "none" && !target.allowNoChecks)) {
      if (late) return stop(c.state === "none" ? `no checks reported within ${CHECKS_LIMIT_MINUTES} minutes (set allowNoChecks to merge without CI)` : `checks still pending after ${CHECKS_LIMIT_MINUTES} minutes${c.detail ? `: ${c.detail}` : ""}`);
      rec.mergePending = { since: rec.mergePending!.since, note: c.state === "none" ? "no checks reported yet" : "checks pending" };
      rec.mergeError = undefined;
      return;
    }
    deps.merge(target.path, rec.pr!, rec.head!);
    rec.mergePending = undefined;
    rec.mergeError = undefined;
    rec.merged = true;
    log(home, rec, "ship: merged");
    runAfterMergeOnce(rec, target, home, deps);
  } catch (e) {
    stop(msg(e));
  }
}

/** Load the Task, make the worktree and save the record in `intake`. */
export function start(targetName: string, target: Target, ref: string, home = join(homedir(), ".lightsout"), deps = realDeps): TaskRecord {
  const task = deps.load(target.intake, ref, target.path);
  checkIssue(target, task, deps);
  const runId = new Date().toISOString().replace(/\D/g, "").slice(0, 17);
  const branch = `lightsout/${runId}-${slugOf(task.title)}`;
  const runDir = join(home, "runs", targetName, runId);
  const worktree = join(home, "worktrees", targetName, runId);
  mkdirSync(runDir, { recursive: true });
  const base = baseRef(target.path, target.base);
  addWorktree(target.path, worktree, branch, base);
  const baseSha = refSha(target.path, base);
  const rec: TaskRecord = { target: targetName, runId, task, state: "intake", branch, worktree, base, baseSha, runDir, costUsd: 0, history: [] };
  setState(rec, "intake", { home, target, deps });
  return rec;
}

/** The reply to a waiting question: `reply`, else the unmarked ticket comments after the question. Undefined while there is none. */
export function findReply(rec: TaskRecord, target: Target, reply?: string, deps = realDeps): string | undefined {
  if (rec.state !== "waiting" || !rec.waitingFor) throw new Error(`Task ${rec.runId} is not waiting for a reply (${rec.state})`);
  const text = reply ?? repliesAfterQuestion(deps.comments(target.path, rec.task.source)).join("\n\n");
  return text.trim() || undefined;
}

/** Hand a reply to a waiting Task: the next `advance` resumes its agent session with it. */
export function resume(rec: TaskRecord, target: Target, reply: string, home = join(homedir(), ".lightsout"), deps = realDeps): TaskRecord {
  const o = { home, target, deps };
  if (rec.waitingFor?.kind !== "plan") setState(rec, "build", o, { askedQuestion: rec.waitingFor?.text, waitingFor: undefined, reply, replyKind: "answer" });
  else if (isApproval(reply)) setState(rec, "build", o, { approvedPlan: rec.waitingFor.text, waitingFor: undefined, reply: "The plan is approved. Implement it.", replyKind: undefined });
  else setState(rec, "plan", o, { waitingFor: undefined, reply });
  return rec;
}

/** Put a stopped Task back in the state it stopped in; the next `advance` continues there, with worktree, branch, session and cost kept. A build that stopped on a missing or invalid result takes the saved agent.json if it parses now. */
export function retry(rec: TaskRecord, target: Target, home = join(homedir(), ".lightsout"), deps = realDeps): TaskRecord {
  if (rec.state !== "stopped") throw new Error(`Task ${rec.runId} is not stopped (${rec.state})`);
  const from = rec.history.at(-2)?.state ?? "intake";
  // A delivered Task only has to finish: its PR exists and the branch holds the work.
  if (!existsSync(rec.worktree) && !(from === "ship" && rec.pr)) throw new Error(`Task ${rec.runId} cannot retry: its worktree is gone (${rec.worktree})`);
  const o = { home, target, deps };
  setState(rec, from, o, { reason: undefined, retriedAfter: rec.reason, resultStale: from === "verify" && rec.repairedResult ? true : undefined });
  if (from === "build") {
    try {
      const parsed = parseResult(readOutput(readFileSync(join(rec.runDir, "agent.json"), "utf8")).text);
      if (parsed.result && !parsed.result.question) {
        writeFileSync(join(rec.runDir, "assumptions.json"), JSON.stringify(parsed.result.assumptions, null, 2));
        setState(rec, "verify", o, { summary: parsed.result.summary, assumptions: parsed.result.assumptions });
      }
    } catch {} // no usable agent.json: build runs the agent again
  }
  return rec;
}

/** `watch --until-idle` stops after two idle rounds in a row: GitHub's issue search lags behind new issues, so one empty round can be wrong. */
export function shouldStopWatching(idleRounds: number): boolean {
  return idleRounds >= 2;
}

/** One watch round: resume every waiting Task of the target that has a reply, one at a time. A Task that errors is skipped, never fatal. Then, if the target has `pickup`, start the next ready tickets. Returns the round's line and whether it was idle. */
export function watchRound(targetName: string, target: Target, home = join(homedir(), ".lightsout"), deps = realDeps, now = new Date(), room = Infinity): { line: string; idle: boolean; started: string[] } {
  return withTargetLock(targetName, home, () => watchRoundLocked(targetName, target, home, deps, now, room));
}

function watchRoundLocked(targetName: string, target: Target, home: string, deps: Deps, now: Date, room: number): { line: string; idle: boolean; started: string[] } {
  stopInterrupted(targetName, home);
  const waiting = listTasks(targetName, home).filter((r) => r.state === "waiting");
  const resumed: string[] = [];
  for (const rec of waiting) {
    try {
      let text = findReply(rec, target, undefined, deps);
      if (!text) {
        const w = rec.waitingFor!;
        const hours = target.ask.timeoutHours;
        const since = Date.parse([...rec.history].reverse().find((h) => h.state === "waiting")!.at);
        if (w.kind !== "question" || now.getTime() - since <= hours * 3_600_000) continue; // a plan never times out
        const say = (t: string) => {
          try {
            deps.post(target.path, rec.task.source, noteComment(t));
          } catch (e) {
            rec.commentError = msg(e);
            saveTask(rec, home);
          }
        };
        if (w.risk !== "low" || !w.default) {
          if (!rec.blockedPosted) {
            rec.blockedPosted = true;
            saveTask(rec, home);
            say(`no answer within ${hours} hours; this Task is blocked until someone answers.`);
          }
          continue;
        }
        rec.lightsoutAssumptions = [...(rec.lightsoutAssumptions ?? []), { point: w.text, assumed: w.default, why: `no answer within ${hours} hours`, risk: "low" }];
        say(`no answer within ${hours} hours; going ahead with the recommended default: ${w.default}`);
        text = `No answer within ${hours} hours. Go ahead with your recommended default: ${w.default}.`;
      }
      advance(resume(rec, target, text, home, deps), target, home, deps);
      resumed.push(rec.runId);
    } catch (e) {
      warn(home, targetName, `${rec.task.source} ${rec.runId} ${(e as Error).message}`);
    }
  }
  const retried: string[] = [];
  for (const rec of listTasks(targetName, home)) {
    const reason = rec.reason ?? "";
    const count = rec.autoRetries ?? rec.limitRetries ?? 0;
    if (rec.state !== "stopped" || count >= 5 || /Gate still failing after the repair rounds/i.test(reason)) continue;
    const waitMinutes = /hit your .*limit/i.test(reason) ? 60 : NETWORK_STOP.test(reason) ? 10 : 0;
    if (!waitMinutes) continue;
    const since = Date.parse([...rec.history].reverse().find((h) => h.state === "stopped")?.at ?? "");
    if (!(now.getTime() - since >= waitMinutes * 60_000)) continue;
    try {
      const n = count + 1;
      retry(rec, target, home, deps);
      rec.autoRetries = n;
      rec.limitRetries = n; // kept in step with autoRetries for records read by older code
      saveTask(rec, home);
      const issue = issueOf(rec.task);
      retried.push(issue ? `#${issue}` : rec.runId);
      advance(rec, target, home, deps);
    } catch (e) {
      warn(home, targetName, `${rec.task.source} ${rec.runId} ${(e as Error).message}`);
    }
  }
  // Delivered PRs waiting for their checks: look again; the round never waits for them.
  const settled: string[] = [];
  const stillPending: string[] = [];
  for (const rec of listTasks(targetName, home)) {
    if (rec.state !== "done" || !rec.mergePending || !rec.pr || !rec.head) continue;
    try {
      settleMerge(rec, target, home, deps, now);
      saveTask(rec, home);
      if (rec.mergePending) stillPending.push(rec.runId);
      else settled.push(rec.runId);
      if (rec.merged && !rec.bench && /^(github|azure-boards):/.test(rec.task.source)) {
        try {
          rec.statusCommentId = deps.post(target.path, rec.task.source, statusComment("done", rec), rec.statusCommentId) ?? rec.statusCommentId;
        } catch (e) {
          rec.commentError = msg(e);
        }
        saveTask(rec, home);
      }
    } catch (e) {
      warn(home, targetName, `${rec.task.source} ${rec.runId} ${(e as Error).message}`);
    }
  }
  const started: string[] = [];
  const picked = target.pickup && room > 0 ? pickUp(targetName, target, home, deps, room, started, now) : [];
  // Idle: nothing happened, and no waiting question could still time out (a high-risk one is final once its note is posted).
  const mayTimeOut = waiting.some((r) => r.state === "waiting" && r.waitingFor?.kind === "question" && ((r.waitingFor.risk === "low" && r.waitingFor.default) || !r.blockedPosted));
  const summary = `waiting ${waiting.length}, resumed ${resumed.join(" ") || "none"}${retried.length ? `, retried ${retried.join(" ")}` : ""}${settled.length || stillPending.length ? `, merge checks: settled ${settled.join(" ") || "none"}, pending ${stillPending.join(" ") || "none"}` : ""}${target.pickup ? `, picked up ${picked.map((n) => `#${n}`).join(" ") || "none"}` : ""}`;
  appendActivity(home, targetName, `watch: ${summary}`, now);
  return { line: `[${now.toTimeString().slice(0, 8)}] ${summary}`, idle: !resumed.length && !retried.length && !picked.length && !mayTimeOut && !settled.length && !stillPending.length, started };
}

/** Whether a Task that `watch` started can still move on without a person: it is mid-run, stopped with an automatic retry to come, or waiting on a question that times out into its default. */
export function canMoveOn(rec: TaskRecord): boolean {
  if (rec.state === "done") return false;
  if (rec.state === "waiting") return rec.waitingFor?.kind === "question" && rec.waitingFor.risk === "low" && !!rec.waitingFor.default;
  if (rec.state !== "stopped") return true;
  const reason = rec.reason ?? "";
  const count = rec.autoRetries ?? rec.limitRetries ?? 0;
  return count < 5 && !/Gate still failing after the repair rounds/i.test(reason) && (/hit your .*limit/i.test(reason) || NETWORK_STOP.test(reason));
}

/** The `watch --max` exit report: each Task it started and how it stands. */
export function startedReport(targetName: string, runIds: string[], home = join(homedir(), ".lightsout")): string[] {
  const recs = listTasks(targetName, home);
  return runIds.map((id) => {
    const r = recs.find((x) => x.runId === id);
    if (!r) return `${id}: record not found`;
    const issue = issueOf(r.task);
    return `${issue ? `#${issue} ` : ""}${id}: ${r.state}${r.state === "stopped" && r.reason ? ` (${r.reason})` : ""}${r.state === "waiting" ? " (waiting for a person)" : ""}`;
  });
}

/** Stop reasons caused by the network, not the Task: `watch` retries them after 10 minutes. */
export const NETWORK_STOP =/ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|Could not resolve host|Can't reach the API server|error connecting to|Connection timed out|unable to access 'https:\/\//i;

/** Whether today's spend has reached `caps.maxDailyUsd`. Says so once per day in the Activity feed: a round every few minutes must not fill it. */
function dailyLimitReached(targetName: string, target: Target, home: string, now: Date): boolean {
  const limit = target.caps.maxDailyUsd;
  if (limit === undefined) return false;
  const day = localDay(now);
  const spent = listTasks(targetName, home).reduce((sum, r) => sum + spentOnDay(r, day), 0);
  if (spent < limit) return false;
  const text = `pickup paused: daily limit of $${limit} reached`;
  if (!readFeed(home, targetName).some((l) => l.startsWith(day) && l.includes(text))) {
    const full = `${text} ($${spent.toFixed(2)} spent today); starts no new Task until tomorrow`;
    console.log(full);
    appendActivity(home, targetName, full, now);
  }
  return true;
}

/** Start and advance the open issues matching `pickup`, oldest first, when no Task of the target is mid-run. Returns the issue numbers started. */
function pickUp(targetName: string, target: Target, home: string, deps: Deps, room = Infinity, started: string[] = [], now = new Date()): number[] {
  const picked: number[] = [];
  try {
    if (dailyLimitReached(targetName, target, home, now)) return picked;
    const paused = pickupPausedReason(home, targetName);
    if (paused) {
      const text = `pickup paused: ${paused}; run: lightsout resume-pickup ${targetName}`;
      if (!readFeed(home, targetName).some((l) => l.startsWith(localDay(now)) && l.includes(text))) warn(home, targetName, text);
      return picked;
    }
    // An unreadable record can't say which issue it was, so it might be picked up a second time: pause pickup until the file is fixed or removed.
    const bad = unreadableRecords(targetName, home);
    if (bad.length) {
      warn(home, targetName, `pickup paused: unreadable Task record ${bad.join(", ")}; fix or remove it`);
      return picked;
    }
    const tasks = listTasks(targetName, home);
    if (tasks.some((r) => r.state !== "waiting" && r.state !== "done" && r.state !== "stopped")) return picked;
    const seen = new Set(tasks.map((r) => r.task.source));
    for (const issue of deps.issues(target.path, target.pickup!).sort((a, b) => a.number - b.number)) {
      if (picked.length >= room) break;
      try {
        if (seen.has(`github:${issue.number}`) || openBlockersOf(target, issue.body, issue.number, deps).length) continue;
        if (target.github?.issues && !target.github.issues.includes(issue.number)) continue;
        // Tasks started earlier in this round have spent money: look again before each start.
        if (dailyLimitReached(targetName, target, home, now)) break;
        const next = start(targetName, target, String(issue.number), home, deps);
        picked.push(issue.number);
        started.push(next.runId);
        advance(next, target, home, deps);
      } catch (e) {
        warn(home, targetName, `pickup: #${issue.number}: ${(e as Error).message}`);
      }
    }
  } catch (e) {
    warn(home, targetName, `pickup: ${(e as Error).message}`);
  }
  return picked;
}

/** Flag the Task: the marker of the stored sealed files turned up in `where`. */
function notePeek(rec: TaskRecord, where: string) {
  if (!rec.sealPeek?.includes(where)) rec.sealPeek = [...(rec.sealPeek ?? []), where];
}

/** The hold reason of a flagged Task, or undefined. */
export const sealPeekHold = (rec: TaskRecord): string | undefined => rec.sealPeek?.length ? `the builder may have read the sealed tests: their marker turned up in ${rec.sealPeek.join(" and ")}` : undefined;

/** Continue a saved record from its current state until `done` or `stopped`, saving after every change. Writes the ledger line at the end. */
export function advance(rec: TaskRecord, target: Target, home = join(homedir(), ".lightsout"), deps = realDeps): TaskRecord & { outcome: Outcome } {
  // An agent that touches the shared .git config or hooks stops the Task before lightsout runs any git of its own; nothing is undone.
  const inner = deps.agent;
  deps = { ...deps, agent: (opts) => {
    // `caps.maxBudgetUsd` covers the whole Task: each call gets what is left. A resumed call's reported cost includes its session so far, so that is added back.
    const prev = (opts.resume && rec.sessionCosts?.[opts.resume]) || 0;
    const left = target.caps.maxBudgetUsd - rec.costUsd;
    if (left <= 0) {
      const retried = rec.history.some((h) => h.state === "stopped") ? "; a retry keeps the cost already spent, so raise caps.maxBudgetUsd to go on" : "";
      return { stdout: "", stderr: "", costUsd: 0, ok: false, reason: `Task budget of $${target.caps.maxBudgetUsd} used up ($${rec.costUsd} spent)${retried}` };
    }
    const before = gitCodeFingerprint(opts.cwd);
    const total = inner({ ...opts, sealMarker: rec.sealMarker, maxBudgetUsd: left + prev, feed: { home, target: rec.target, prefix: `${rec.task.source} ${rec.runId}` } });
    // `total_cost_usd` of a resumed session is its running total: keep it per session and charge only the difference.
    const run = { ...total, costUsd: Math.max(0, total.costUsd - prev) };
    log(home, rec, total.ok ? `agent: finished, $${run.costUsd.toFixed(2)}` : `agent: ${total.reason}`);
    // Booked here, per call, so a later call in the same Gate repair loop sees what the earlier ones spent.
    rec.costUsd += run.costUsd;
    if (total.costUnknown) rec.unknownCostCalls = (rec.unknownCostCalls ?? 0) + 1;
    if (run.costUsd > 0) bookDay(rec, run.costUsd);
    rec.turns = (rec.turns ?? 0) + (run.turns ?? 0);
    const session = total.sessionId ?? opts.resume;
    // A run without a total (timeout, spawn error) must not reset the stored one.
    if (session && total.costUsd > 0 && !total.costUnknown) rec.sessionCosts = { ...rec.sessionCosts, [session]: total.costUsd };
    if (total.sealedSeen || (rec.sealMarker && [total.text, total.stdout, total.stderr].some((t) => t?.includes(rec.sealMarker!)))) notePeek(rec, "the agent's tool calls or output");
    const changed = fingerprintDiff(before, gitCodeFingerprint(opts.cwd));
    return changed.length ? { ...run, ok: false, reason: `the agent changed git config or hooks, which later run as the user: ${changed.join(", ")}` } : run;
  } };
  const o = { home, target, deps };
  const { runDir, worktree, base } = rec;
  const instructions = [target.instructions.replaceAll("{issue}", issueOf(rec.task) ?? ""), commandsSection(target, "build")].filter(Boolean).join("\n\n");
  const stop = (reason: string, outcome: Outcome = "failed") => {
    setState(rec, "stopped", o, { reason });
    return outcome;
  };
  let outcome: Outcome = "failed";
  let removed = false;
  const commandMs = commandLimitMs(target.caps);
  const agentOpts = { cwd: worktree, prompt: "", maxTurns: target.caps.maxTurns, maxBudgetUsd: target.caps.maxBudgetUsd, timeoutMs: target.caps.wallMinutes * 60_000, stallMs: (target.caps.stallMinutes ?? 15) * 60_000, passEnv: target.passEnv, ...stageSettings(target, "build") };
  const sealOpts = { ...agentOpts, ...stageSettings(target, "seal") };
  const reviewOpts = { ...agentOpts, ...stageSettings(target, "review") };

  while (rec.state !== "done" && rec.state !== "stopped" && rec.state !== "waiting") {
    if (rec.state === "intake") {
      const setup = runCommands(worktree, target.setup, { passEnv: target.passEnv, timeoutMs: commandMs });
      writeFileSync(join(runDir, "setup.log"), setup.output);
      if (setup.timedOut !== undefined) outcome = stop(timeoutReason("setup", setup.timedOut, commandMs));
      else if (!setup.ok) outcome = stop("setup failed, see setup.log");
      else setState(rec, target.sealed && !rec.sealed ? "seal" : !rec.bench && (rec.plan ?? target.planGate) ? "plan" : "build", o);
    } else if (rec.state === "seal") {
      const reason = timedStage(rec, "seal", () => seal(rec, target, home, deps, sealOpts));
      if (reason) outcome = stop(reason, "stopped");
      else setState(rec, !rec.bench && (rec.plan ?? target.planGate) ? "plan" : "build", o);
    } else if (rec.state === "plan") {
      // Plan mode changes nothing; the agent's last message is the plan (a reply resumes the session for a new one).
      const resume = rec.reply ? rec.sessionId : undefined;
      agentOpts.prompt = rec.reply && resume ? rec.reply : `${promptFor(rec.task.body, instructions, false)}\n## Now\n\nDo not change anything yet. Reply with a short plan: approach, files to touch, tests to add, open points.\n`;
      writeFileSync(join(runDir, "plan-prompt.md"), agentOpts.prompt);
      const agent = timedStage(rec, "plan", () => deps.agent({ ...agentOpts, resume, plan: true })); // no schema: the last message is the plan text
      writeFileSync(join(runDir, "plan.json"), agent.stdout);
      rec.sessionId = agent.sessionId ?? rec.sessionId;
      if (!agent.ok) { outcome = stop(agent.reason); continue; }
      rec.reply = undefined;
      rec.replyKind = undefined;
      const plan = agent.text?.trim();
      if (!plan) { outcome = stop("plan run returned no plan", "stopped"); continue; }
      setState(rec, "waiting", o, { waitingFor: { kind: "plan", text: plan } });
      try {
        deps.post(target.path, rec.task.source, planComment(plan));
      } catch (e) {
        rec.commentError = msg(e);
        saveTask(rec, home);
      }
      outcome = "waiting";
    } else if (rec.state === "build") {
      const resume = rec.reply ? rec.sessionId : undefined;
      agentOpts.prompt = rec.reply && resume ? `${replyText(rec)}\n${CONTRACT}` : promptFor(rec.task.body, instructions);
      writeFileSync(join(runDir, "prompt.md"), agentOpts.prompt);
      let agent = timedStage(rec, "build", () => deps.agent({ ...agentOpts, resume, jsonSchema: resultJsonSchema }));
      if (resume && sessionGone(agent)) {
        rec.sessionId = undefined;
        agentOpts.prompt = freshPrompt(rec, instructions);
        writeFileSync(join(runDir, "prompt.md"), agentOpts.prompt);
        agent = timedStage(rec, "build", () => deps.agent({ ...agentOpts, jsonSchema: resultJsonSchema }));
      }
      writeFileSync(join(runDir, "agent.json"), agent.stdout);
      writeFileSync(join(runDir, "agent.err"), agent.stderr);
      rec.sessionId = agent.sessionId ?? rec.sessionId;
      if (!agent.ok) { outcome = stop(agent.reason); continue; }
      rec.reply = undefined;
      rec.replyKind = undefined;
      const parsed = parseResult(agent.text);
      if (parsed.result) {
        writeFileSync(join(runDir, "assumptions.json"), JSON.stringify(parsed.result.assumptions, null, 2));
        rec.summary = parsed.result.summary;
        rec.assumptions = parsed.result.assumptions;
      }
      // A question waits for a reply, keeping worktree and session; no valid result stops, nothing is committed for the agent.
      if (parsed.result?.question && rec.bench) {
        // Nobody answers a replay: the question becomes an Assumption and the build goes on (channel `none`).
        const q = parsed.result.question;
        const asked = (rec.lightsoutAssumptions ?? []).length;
        if (asked >= 10) { outcome = stop("the agent kept asking questions during a bench replay"); continue; }
        const assumed = q.default || "use your own judgement";
        rec.lightsoutAssumptions = [...(rec.lightsoutAssumptions ?? []), { point: q.text, assumed, why: "bench replay: nobody to ask", risk: q.risk }];
        setState(rec, "build", o, { askedQuestion: q.text, reply: `Nobody can answer your question. Go ahead with: ${assumed}\n`, replyKind: undefined });
      } else if (parsed.result?.question) {
        const q = parsed.result.question;
        setState(rec, "waiting", o, { waitingFor: { kind: "question", text: q.text, risk: q.risk, default: q.default }, blockedPosted: false });
        try {
          deps.post(target.path, rec.task.source, questionComment(q));
        } catch (e) {
          rec.commentError = msg(e);
          saveTask(rec, home);
        }
        outcome = "waiting";
      } else if (parsed.reason) outcome = stop(parsed.reason, "stopped");
      else setState(rec, "verify", o);
    } else if (rec.state === "verify") {
      // The Gate decides, not the agent's claim; a Gate that still fails after the repair rounds delivers nothing.
      // A repair round's result describes the code as it now is; one that doesn't parse keeps the previous summary and Assumptions.
      const keepResult = (a: AgentRun) => {
        rec.repairRounds = (rec.repairRounds ?? 0) + 1;
        const r = a.ok ? parseResult(a.text).result : undefined;
        if (r) { rec.summary = r.summary; rec.assumptions = r.assumptions; rec.repairedResult = true; rec.resultStale = undefined; writeFileSync(join(runDir, "assumptions.json"), JSON.stringify(r.assumptions, null, 2)); }
        return a;
      };
      const commitLeft = () => {
        tidyFiles(worktree, base);
        if (git(worktree, ["status", "--porcelain"])) {
          git(worktree, ["add", "-A"]);
          git(worktree, ["commit", "-q", "-m", `chore: commit what the agent left uncommitted\n\nlightsout run ${rec.runId}`]);
        }
      };
      // ADR 0014: the Gate and sealed tests must run on the code that will land.
      const synced = rec.bench ? { reason: "", rounds: 0 } : timedStage(rec, "sync", () => syncWithBase(home, rec, target, worktree, deps, (p) => deps.agent({ ...agentOpts, prompt: p, resume: rec.sessionId, jsonSchema: resultJsonSchema }), commitLeft));
      if (synced.reason) { outcome = stop(synced.reason); continue; }
      log(home, rec, "verify: running the Gate");
      const repairAgent = (opts: Parameters<Deps["agent"]>[0]) => timedStage(rec, "repair", () => deps.agent(opts));
      const gate = timedStage(rec, "gate", () => deps.gate({
        cwd: worktree,
        base,
        gate: target.gate,
        passEnv: target.passEnv,
        timeoutMs: commandMs,
        rounds: Math.max(0, target.caps.repairRounds - synced.rounds),
        sessionId: rec.sessionId,
        repair: (p, resume) => keepResult(repairAgent({ ...agentOpts, prompt: p, resume, jsonSchema: resultJsonSchema })),
      }));
      writeFileSync(join(runDir, "gate.log"), gate.output);
      if (!gate.ok) { outcome = stop(gate.reason); continue; }
      commitLeft();
      if (target.sealed && rec.sealed?.length) {
        const reason = timedStage(rec, "sealed", () => runSealed(home, rec, target, worktree, runDir, base, deps, agentOpts, keepResult, commitLeft));
        if (reason) { outcome = stop(reason); continue; }
      }
      // ADR 0015: what decides is a run on a fresh checkout of the commit, which no ignored or untracked file can fool.
      const commitSealed = () => {
        if (!target.sealed || !rec.sealed?.length) return;
        const names = rec.sealed.map((f) => f.path);
        for (const f of names) {
          mkdirSync(dirname(join(worktree, f)), { recursive: true });
          writeFileSync(join(worktree, f), stripSealMarker(readFileSync(join(runDir, "sealed", f))));
        }
        git(worktree, ["add", "--", ...names]);
        git(worktree, ["commit", "-q", "-m", SEALED_COMMIT, "--", ...names]);
      };
      commitSealed();
      const fresh = () => timedStage(rec, "fresh", () => {
        rec.review = undefined;
        const reviews = target.reviews;
        const dir = (reviews || target.screenshots) && mkdtempSync(join(runDir, "review-"));
        const head = dir && refSha(worktree, "HEAD");
        const env = dir && head ? { LIGHTSOUT_EVIDENCE: dir, LIGHTSOUT_ISSUE: issueOf(rec.task) ?? "", LIGHTSOUT_HEAD: head } : undefined;
        const sealed = target.sealed && rec.sealed?.length ? { command: sealedCommand(target.sealed.run, rec.sealed.map((f) => f.path)), files: rec.sealed } : undefined;
        return freshCheck({ worktree, passEnv: target.passEnv, setup:target.setup, gate:target.gate, sealed, commandTimeoutMs: commandMs,
          privateCheck: target.privateCheck ? {command:target.privateCheck,base:refSha(worktree,rec.syncedBase ?? base),sealedRun:sealed?.command ?? "", env} : undefined,
          review: reviews && dir && head ? cwd => {
            log(home, rec, "verify: " + reviews.map(r => r.name).join(", "));
            return timedStage(rec, "review", () => reviewRevision({ cwd, rec, base:refSha(worktree,rec.syncedBase ?? base), head, dir, reviews, commands:commandsSection(target, "review"), agent:deps.agent, options:reviewOpts }));
          } : undefined,
        });
      });
      let clean = fresh();
      writeFileSync(join(runDir, "fresh.log"), clean.output);
      if (clean.timedOut) { outcome = stop(clean.timedOut); continue; }
      if (!clean.ok) {
        log(home, rec, "verify: failed in a fresh checkout");
        const stopReason = (c: typeof clean) => c.verdict && c.verdict.kind !== "accepted" ? privateStopReason(c.verdict) : freshStopReason(c.missing);
        if (clean.verdict?.kind === "refused") { outcome = stop(privateStopReason(clean.verdict)); continue; }
        if (!rec.sessionId) { outcome = stop(`${stopReason(clean)} (the agent has no session to resume)`); continue; }
        if (rec.sealed?.length) dropSealedCommit(worktree);
        const a = keepResult(repairAgent({ ...agentOpts, prompt: clean.verdict ? privateRepairPrompt(clean.output, clean.verdict.kind === "accepted" ? undefined : clean.verdict.source) : freshRepairPrompt(clean.output, clean.missing), resume: rec.sessionId, jsonSchema: resultJsonSchema }));
        if (!a.ok) { outcome = stop(`fresh checkout repair round: ${a.reason}`); continue; }
        rec.sessionId = a.sessionId ?? rec.sessionId;
        commitLeft();
        commitSealed();
        clean = fresh();
        writeFileSync(join(runDir, "fresh.log"), clean.output);
        if (clean.timedOut) { outcome = stop(clean.timedOut); continue; }
        if (!clean.ok) { outcome = stop(stopReason(clean)); continue; }
      }
      // Sealed test strength: informs the PR only, never the outcome.
      rec.mutation = undefined;
      if (rec.bench) {
        // A replay ends here: nothing is pushed, opened, commented or sent.
        outcome = "committed";
        setState(rec, "done", o);
        continue;
      }
      if (target.sealed && rec.sealed?.length && (target.sealed.mutants ?? 10) > 0) {
        try {
          rec.mutation = timedStage(rec, "strength", () => mutationRun({ worktree, base: refSha(worktree, rec.syncedBase ?? base), setup: target.setup, passEnv: target.passEnv, setupTimeoutMs: commandMs, sealedCommand: sealedCommand(target.sealed!.run, rec.sealed!.map((f) => f.path)), sealedPaths: rec.sealed!.map((f) => f.path), cap: target.sealed!.mutants ?? 10 }));
        } catch (e) {
          log(home, rec, `verify: sealed test strength not measured: ${(e as Error).message}`);
        }
      }
      // Tripwire: the marker of the stored sealed files in any commit the build made (added, even if removed again).
      if (rec.sealMarker && git(worktree, ["log", "--format=%H", "-S", rec.sealMarker, `${base}..HEAD`]).trim()) notePeek(rec, "the commits");
      saveTask(rec, home);
      setState(rec, "ship", o);
    } else if (rec.state === "ship") {
      const issue = issueOf(rec.task);
      const resumedPr = rec.pr; // set when an earlier attempt delivered and then died
      let syncHold: string | undefined = sealPeekHold(rec) ?? (rec.syncError ? `not synced with the base: ${rec.syncError}` : undefined);
      if (rec.syncedBase && !rec.syncError && !resumedPr) {
        // The base may have moved while verify ran: check the merged result again, up to 2 times.
        const err = fetchBase(worktree);
        let now = "";
        try { now = refSha(worktree, base); } catch { /* keep the last sync */ }
        if (target.reviews && (err || !now)) syncHold = "cannot confirm the reviewed base";
        if (!err && now && now !== rec.syncedBase) {
          if ((rec.resyncs ?? 0) < 2) {
            rec.resyncs = (rec.resyncs ?? 0) + 1;
            // The sealed tests are copied in again by verify.
            if (rec.sealed?.length) dropSealedCommit(worktree);
            log(home, rec, `ship: ${target.base} moved, back to verify`);
            setState(rec, "verify", o);
            continue;
          }
          syncHold = "base kept moving during verify";
        }
      }
      outcome = resumedPr || Number(git(worktree, ["rev-list", "--count", `${base}..HEAD`])) > 0 ? "committed" : "no-changes";
      try {
        if (outcome === "committed" && target.delivery !== "commit" && !resumedPr) {
          checkIssue(target,rec.task,deps);
          rec.head = refSha(worktree,"HEAD");
          if (target.reviews && (!rec.review || rec.review.head !== rec.head || rec.review.base !== rec.syncedBase)) throw new Error("No approval for the current revision and base");
          const gateOutput = readFileSync(join(runDir, "gate.log"), "utf8");
          const sealedLog = rec.sealed?.length && target.sealed ? readFileSync(join(runDir, "sealed.log"), "utf8").trim().split(/\r?\n/).at(-1)! : "";
          const hasSealed = !!(rec.sealed?.length && target.sealed);
          const peek = sealPeekHold(rec);
          const peekNote = peek ? `**Held: ${peek}.** Treat the sealed tests as seen by the builder.\n\n` : "";
          const retryNote = peekNote + (rec.retriedAfter ? `**Shipped on a retry.** An earlier attempt stopped: ${rec.retriedAfter}\n\n` : "");
          const stale = rec.resultStale;
          let shots = "";
          const shotDir = target.screenshots && evidenceDir(runDir);
          if (target.screenshots && target.delivery === "pr") {
            try {
              if (!shotDir) throw new Error("no evidence folder");
              shots = publishScreenshots({ repo: target.path, dir: shotDir, names: target.screenshots, folder: rec.runId });
            } catch (e) {
              log(home, rec, `ship: screenshots not published: ${msg(e)}`);
              shots = `## Screenshots\n\nNot published: ${msg(e).replace(/\s+/g, " ").slice(0, 300)}\n\n`;
            }
          }
          const body = retryNote + prBody(stale ? `The agent's summary and Assumptions from the stopped attempt are left out: they described failures that the retry no longer shows. ${checksPassed(target, hasSealed, "on the retry")}.` : rec.summary ?? "", stale ? rec.lightsoutAssumptions ?? [] : allAssumptions(rec), gateOutput, rec.sealed?.length && target.sealed ? { files: rec.sealed.map((f) => f.path), result: sealedLog } : undefined, syncNotes(rec) + `${freshSentence(target, hasSealed)}\n\n` + (rec.mutation ? mutationSection(rec.mutation) : "") + shots) +(issue ? `\nCloses #${issue}\n` : "");
          rec.pr = deps.deliver({ delivery: target.delivery, repo: target.path, worktree, branch: rec.branch, base: target.base, task: rec.task.title, workItem: workItemOf(rec.task), body: (rec.review?.notes ?? "") + body });
          log(home, rec, `ship: delivered ${rec.pr ?? rec.branch}`);
          saveTask(rec, home); // a crash from here on must not lose the PR
        }
      } catch (e) {
        outcome = stop(`delivery failed: ${msg(e)}`);
        continue;
      }
      if (resumedPr) {
        const st = deps.state ?? (deps.merge === mergePr ? prState : undefined);
        if (st?.(target.path, resumedPr) === "MERGED") {
          rec.merged = true;
          rec.mergePending = undefined;
          rec.mergeError = undefined;
          log(home, rec, "ship: the PR was already merged");
          runAfterMergeOnce(rec, target, home, deps);
        }
      }
      const canMerge = !rec.merged && target.merge && rec.pr && rec.head && rec.sealed?.length && target.sealed && !isAzureRemote(rec.pr);
      // Risky changes (dependencies, CI, agent instructions, removed tests) get a person's look first; list them before the worktree goes.
      const gitHere = existsSync(worktree) ? worktree : target.path; // worktrees share the repository's objects
      let reviewable: { reason: string; diff: string } | undefined;
      if (canMerge) {
        try {
          const files = parseNameStatus(git(gitHere, ["diff", "--name-status", "-z", rec.syncedBase ?? base, rec.head!]));
          const reason = mergeHoldReason(files, target.hold);
          rec.mergeHeld = syncHold ?? reason;
          // ADR 0016: an agent reviews a hold from the files only, never one from the sync, and never a change to CI or agent instructions.
          if (!syncHold && reason && !humanOnlyFiles(files).length) reviewable = { reason, diff: git(gitHere, ["diff", `${rec.syncedBase ?? base}..${rec.head!}`]) };
        } catch (e) {
          rec.mergeHeld = `could not list the changed files: ${msg(e)}`;
        }
      }
      if (canMerge && reviewable && rec.mergeHeld) {
        const review = timedStage(rec, "heldPr", () => reviewHeld(rec, target, home, deps, reviewOpts, reviewable.reason, reviewable.diff));
        const num = /(\d+)\/?$/.exec(rec.pr!)?.[1];
        const postOnPr = (text: string) => {
          try {
            if (!num) throw new Error(`no PR number in ${rec.pr}`);
            deps.post(target.path, `github:${num}`, text);
            return true;
          } catch (e) {
            rec.commentError = msg(e);
            return false;
          }
        };
        if (review) {
          rec.heldReview = review;
          const body = `lightsout: agent review of a held PR (${review.verdict}).\n\nHeld because: ${reviewable.reason}\n\n${review.notes}`;
          // Approved and recorded on the PR: merge as for an unheld PR. If the record can't be posted, the PR stays held.
          if (postOnPr(body) && review.verdict === "approve") rec.mergeHeld = undefined;
        }
      }
      if (sealPeekHold(rec)) rec.mergeHeld = sealPeekHold(rec); // never cleared by a held-PR review
      // Delivered: the branch keeps the work, so the worktree can go. Any other outcome keeps it to inspect.
      if (outcome === "committed") removed = removeWorktree(target.path, worktree);
      // Merge only with sealed tests that passed in verify (else the Task would not be here); after the worktree is gone, so --delete-branch can drop the local branch. Azure PRs stay drafts.
      if (canMerge && !rec.mergeHeld) {
        rec.mergePending = { since: new Date().toISOString() };
        settleMerge(rec, target, home, deps, new Date());
      }
      setState(rec, "done", o);
    } else {
      outcome = stop(`cannot advance from ${rec.state}`);
    }
  }

  if (rec.bench) return Object.assign(rec, { outcome });
  const task = rec.task;
  const line = { at: new Date().toISOString(), target: rec.target, task: task.title, taskId: task.id, branch: rec.branch, outcome, reason: rec.reason ?? "", pr: rec.pr, merged: rec.merged, mergeHeld: rec.mergeHeld, mergeError: rec.mergeError, summary: rec.summary, assumptions: allAssumptions(rec), costUsd: rec.costUsd, run: runDir, worktree: removed ? undefined : worktree, commentError: rec.commentError };
  appendFileSync(join(home, "ledger.jsonl"), `${JSON.stringify(line)}\n`);
  return Object.assign(rec, { outcome });
}


