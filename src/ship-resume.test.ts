// A Task that died after its PR opened finishes on retry with the same PR, even with the worktree gone.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { advance, retry, start, type Deps } from "./run.ts";
import { loadTaskRecord, saveTask } from "./task.ts";
import { loadTask } from "./intake.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));

test("retry after a crash past delivery keeps the PR, calls deliver no more, and needs no worktree", () => {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  let delivers = 0;
  const deps: Deps = {
    agent: (opts) => {
      writeFileSync(join(opts.cwd, "a.txt"), "a");
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return { ok: true, reason: "", costUsd: 0.1, sessionId: "s", text: JSON.stringify({ summary: "s", assumptions: [], question: null }), stdout: "{}", stderr: "" };
    },
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }),
    deliver: () => (++delivers, "https://x/pull/7"),
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 } } as Target;
  const first = start("t", target, "Add a thing", home, deps);
  advance(first, target, home, deps);
  expect(delivers).toBe(1);
  // Simulate the crash: the record says stopped in ship, with the PR saved and the worktree gone.
  const rec = loadTaskRecord("t", first.runId, home);
  const hist = rec.history.slice(0, rec.history.findLastIndex((h) => h.state === "ship") + 1);
  Object.assign(rec, { state: "stopped", reason: "interrupted", history: [...hist, { state: "stopped", at: new Date().toISOString() }], merged: undefined });
  saveTask(rec, home);
  rmSync(rec.worktree, { recursive: true, force: true });
  git(repo, ["worktree", "prune"]);
  const out = advance(retry(loadTaskRecord("t", first.runId, home), target, home, deps), target, home, deps);
  expect(out).toMatchObject({ state: "done", pr: "https://x/pull/7" });
  expect(delivers).toBe(1);
});
