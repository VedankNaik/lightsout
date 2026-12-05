// lightsout factory: works ready-for-agent issues in a target repo, without adding files to that repo.
// Per issue: implement → review (one Docker sandbox, one branch) → the harness re-runs the Gate
// itself → push the branch from the host → draft PR with an Assumptions table.
// Decisions: ../docs/adr/. Everything the factory needs lives in this folder; the target repo only
// receives branches, draft PRs and issue comments/labels.
//
// Usage (from the lightsout root):  pnpm factory <target-repo-path> ["<gate command>"]
//   e.g.  pnpm factory D:/repos/bonkers "pnpm typecheck && pnpm test"

import { createSandbox, claudeCode } from "@ai-hero/sandcastle";
import { docker } from "@ai-hero/sandcastle/sandboxes/docker";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const MAX_ISSUES = 3;
const ISSUE_TIME_LIMIT_MS = 90 * 60_000;
const MODEL = "claude-sonnet-5-5";
const IMAGE = "lightsout-worker";
const FACTORY_DIR = dirname(fileURLToPath(import.meta.url));

const [targetArg, GATE = "pnpm typecheck && pnpm test"] = process.argv.slice(2);
if (!targetArg) throw new Error('Usage: pnpm factory <target-repo-path> ["<gate command>"]');
const TARGET = resolve(targetArg);

// Secrets live in factory/.env, never in the target repo.
process.loadEnvFile(join(FACTORY_DIR, ".env"));
const env = {
  CLAUDE_CODE_OAUTH_TOKEN: process.env.CLAUDE_CODE_OAUTH_TOKEN ?? "",
  GH_TOKEN: process.env.GH_TOKEN ?? "",
};
for (const [key, value] of Object.entries(env)) if (!value) throw new Error(`${key} is empty in factory/.env`);

const sh = (cmd: string, args: string[], input?: string) =>
  execFileSync(cmd, args, { cwd: TARGET, encoding: "utf8", input }).trim();
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

// New branches start from the target's checkout, so insist it is on the default branch.
const BASE = sh("gh", ["repo", "view", "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"]);
const current = sh("git", ["branch", "--show-current"]);
if (current !== BASE) throw new Error(`${TARGET} is on '${current}'; check out '${BASE}' first.`);

// Sandcastle keeps worktrees under <target>/.sandcastle/; hide them and our result file from the
// target's git with a local, never-committed exclude entry.
const gitCommonDir = sh("git", ["rev-parse", "--git-common-dir"]);
const excludeFile = join(isAbsolute(gitCommonDir) ? gitCommonDir : join(TARGET, gitCommonDir), "info", "exclude");
mkdirSync(dirname(excludeFile), { recursive: true });
const excluded = existsSync(excludeFile) ? readFileSync(excludeFile, "utf8") : "";
for (const pattern of [".sandcastle/", ".lightsout/"])
  if (!excluded.split(/\r?\n/).includes(pattern)) appendFileSync(excludeFile, `\n${pattern}\n`);

const hooks = {
  sandbox: {
    onSandboxReady: [
      { command: "if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; elif [ -f package-lock.json ]; then npm ci; fi" },
    ],
  },
};

const Result = z.object({
  issue: z.number().int().nullable(),
  summary: z.string(),
  assumptions: z.array(
    z.object({
      point: z.string(),
      assumed: z.string(),
      why: z.string(),
      risk: z.enum(["low", "medium", "high"]),
    }),
  ),
});
type Result = z.infer<typeof Result>;

// sandbox.run() has no structured output in Sandcastle 0.18, so the implementer writes this file instead.
function readResult(worktreePath: string): Result | undefined {
  const file = join(worktreePath, ".lightsout", "result.json");
  if (!existsSync(file)) return undefined;
  try {
    const parsed = Result.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  } finally {
    rmSync(file, { force: true });
  }
}

function prBody(issue: number, result: Result, gatePassed: boolean, gateLog: string) {
  const high = result.assumptions.filter((a) => a.risk === "high").length;
  const assumptions =
    result.assumptions.length === 0
      ? "None."
      : [
          "| Risk | Point | Assumed | Why |",
          "| --- | --- | --- | --- |",
          ...result.assumptions.map((a) => `| ${a.risk} | ${cell(a.point)} | ${cell(a.assumed)} | ${cell(a.why)} |`),
        ].join("\n");
  return [
    `**Gate: ${gatePassed ? "passed" : "FAILED"}** · **High-risk Assumptions: ${high}**`,
    "",
    `Closes #${issue}`,
    "",
    result.summary,
    "",
    "## Assumptions",
    "",
    assumptions,
    "",
    "## Gate",
    "",
    `\`${GATE}\` ${gatePassed ? "passed" : "**failed**"}, run by the harness after review.`,
    ...(gatePassed ? [] : ["", "```", gateLog.slice(-4000), "```"]),
    "",
    "_Opened by the lightsout factory. Implemented and reviewed by agents; nothing here is approved by a person yet._",
  ].join("\n");
}

const logFile = (branch: string, name: string) => ({
  type: "file" as const,
  path: join(FACTORY_DIR, "logs", `${branch.replace(/\//g, "-")}-${name}.log`),
});

for (let n = 1; n <= MAX_ISSUES; n++) {
  console.log(`\n=== Issue ${n}/${MAX_ISSUES} in ${TARGET} ===\n`);
  const branch = `lightsout/${Date.now()}`;
  const signal = AbortSignal.timeout(ISSUE_TIME_LIMIT_MS);
  const sandbox = await createSandbox({ branch, cwd: TARGET, sandbox: docker({ imageName: IMAGE, env }), hooks });

  try {
    const implement = await sandbox.run({
      name: "implementer",
      agent: claudeCode(MODEL, { maxTurns: 150, maxBudgetUsd: 15 }),
      promptFile: join(FACTORY_DIR, "implement-prompt.md"),
      idleTimeoutSeconds: 600,
      logging: logFile(branch, "implementer"),
      signal,
    });
    const result = readResult(sandbox.worktreePath);

    if (implement.commits.length === 0) {
      console.log("Implementer made no commits (backlog empty, or every issue blocked). Stopping.");
      break;
    }
    if (!result || result.issue === null) {
      console.log(`Implementer committed on ${branch} but wrote no valid result file. Stopping; inspect the branch.`);
      break;
    }
    const issue = result.issue;

    await sandbox.run({
      name: "reviewer",
      agent: claudeCode(MODEL, { maxTurns: 60, maxBudgetUsd: 5 }),
      promptFile: join(FACTORY_DIR, "review-prompt.md"),
      promptArgs: { BRANCH: branch },
      idleTimeoutSeconds: 600,
      logging: logFile(branch, "reviewer"),
      signal,
    });

    // The Gate: run by the harness, never taken from the agent's word.
    const gate = await sandbox.exec(GATE);
    const gatePassed = gate.exitCode === 0;

    const title = sh("gh", ["issue", "view", String(issue), "--json", "title", "--jq", ".title"]);
    sh("git", ["push", "-u", "origin", branch]);
    const url = sh(
      "gh",
      ["pr", "create", "--draft", "--base", BASE, "--head", branch, "--title", `#${issue} ${title}`, "--body-file", "-"],
      prBody(issue, result, gatePassed, `${gate.stdout}\n${gate.stderr}`),
    );
    // Stop the next pass from picking the same issue; re-add the label if the PR is rejected.
    sh("gh", ["issue", "edit", String(issue), "--remove-label", "ready-for-agent"]);
    console.log(`\nDraft PR: ${url}${gatePassed ? "" : " (Gate FAILED)"}`);
  } finally {
    await sandbox.close();
  }
}

console.log("\nAll done.");
