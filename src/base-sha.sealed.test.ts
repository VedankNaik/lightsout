// Sealed acceptance tests for "save the base commit a Task started from as baseSha".
// Not covered: the remote-tracking case (base resolved to refs/remotes/origin/main), what the
// bench does with baseSha, and any change to `base` beyond checking that it is still a ref, not a sha.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { start, type Deps } from "./run.ts";
import { loadTaskRecord, saveTask } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const sha = (r: object) => (r as { baseSha?: string }).baseSha;
const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0, sessionId: "s1", text, stdout: "{}", stderr: "" });

function setup() {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  writeFileSync(join(repo, "readme.md"), "hello");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "one"]);
  const home = tmp();
  const deps: Deps = {
    agent: () => agentRun("{}"),
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }),
    deliver: () => "https://x/pr/1",
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref) => ({ id: `t-${ref}`, title: `Task ${ref}`, body: ref, source: "text" }) as ReturnType<Deps["load"]>,
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 } } as Target;
  return { repo, home, deps, target };
}

test("start saves the full 40-character commit id main was at as baseSha", () => {
  const s = setup();
  const x = git(s.repo, ["rev-parse", "HEAD"]);
  expect(x).toMatch(/^[0-9a-f]{40}$/);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(sha(rec)).toBe(x);
  expect(sha(loadTaskRecord("t", rec.runId, s.home))).toBe(x);
});

test("after main moves on, the saved record still has the original commit as baseSha", () => {
  const s = setup();
  const x = git(s.repo, ["rev-parse", "HEAD"]);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  writeFileSync(join(s.repo, "more.md"), "more");
  git(s.repo, ["add", "-A"]);
  git(s.repo, ["commit", "-q", "-m", "two"]);
  const y = git(s.repo, ["rev-parse", "main"]);
  expect(y).not.toBe(x);
  const saved = loadTaskRecord("t", rec.runId, s.home);
  expect(sha(saved)).toBe(x);
  expect(sha(saved)).not.toBe(y);
});

test("a Task started after main moved gets the new commit, not a stale one", () => {
  const s = setup();
  const first = start("t", s.target, "First", s.home, s.deps);
  writeFileSync(join(s.repo, "more.md"), "more");
  git(s.repo, ["add", "-A"]);
  git(s.repo, ["commit", "-q", "-m", "two"]);
  const y = git(s.repo, ["rev-parse", "main"]);
  const second = start("t", s.target, "Second", s.home, s.deps);
  expect(sha(second)).toBe(y);
  expect(sha(second)).not.toBe(sha(first));
});

test("control: base stays a ref and a record saved without baseSha still loads", () => {
  const s = setup();
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(rec.base).not.toMatch(/^[0-9a-f]{40}$/);
  expect(rec.base).toMatch(/main$/);
  const old = { ...rec, runId: "20260101000000000" };
  delete (old as { baseSha?: string }).baseSha;
  saveTask(old, s.home);
  const loaded = loadTaskRecord("t", old.runId, s.home);
  expect(sha(loaded)).toBeUndefined();
  expect(loaded.base).toBe(rec.base);
  expect(loaded.state).toBe("intake");
});

