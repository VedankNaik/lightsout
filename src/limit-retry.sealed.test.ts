// Sealed acceptance tests: watchRound retries Tasks stopped by a Claude usage limit.
// Not covered: the exact wording of the round line beyond "retried #N", retry's own
// behaviour (see run.test.ts), a retry that throws (missing worktree), several limit
// Tasks in one round, and the `pnpm lightsout retry` CLI.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { advance, start, watchRound, type Deps } from "./run.ts";
import { loadTaskRecord, saveTask } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const LIMIT = "agent error: You've hit your 5-hour limit · resets 3am (Asia/Kolkata)";
const ok = (): AgentRun => ({ ok: true, reason: "", costUsd: 0.1, sessionId: "s1", text: JSON.stringify({ summary: "did it", assumptions: [] }), stdout: "{}", stderr: "" });

function setup() {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const calls = { agent: 0 };
  let failWith = "";
  const deps: Deps = {
    agent: (opts) => {
      calls.agent++;
      if (failWith) return { ...ok(), ok: false, reason: failWith, text: "" };
      writeFileSync(join(opts.cwd, "a.txt"), String(calls.agent));
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return ok();
    },
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }),
    deliver: () => "https://x/pr/1",
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (_i, ref) => ({ id: `issue-${ref}`, title: `Issue ${ref}`, body: `# Issue ${ref}`, source: `github:${ref}` }),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 } } as Target;
  // A Task stopped by the agent with `reason`, its stopped entry stamped `minutesAgo` before `now`.
  const stopped = (reason: string, now: Date, minutesAgo: number, extra: Record<string, unknown> = {}, n = 82) => {
    failWith = reason;
    const rec = start("t", target, String(n), home, deps);
    advance(rec, target, home, deps);
    failWith = "";
    expect(rec.state).toBe("stopped");
    rec.history.at(-1)!.at = new Date(now.getTime() - minutesAgo * 60_000).toISOString();
    Object.assign(rec, extra);
    saveTask(rec, home);
    calls.agent = 0;
    return rec;
  };
  const load = (runId: string) => loadTaskRecord("t", runId, home) as ReturnType<typeof loadTaskRecord> & { limitRetries?: number };
  return { home, deps, target, calls, stopped, load };
}

const now = new Date(2026, 11, 13, 9, 0, 0);

test("a usage-limit stop more than 60 minutes old is retried, carried on to done, and counted", () => {
  const s = setup();
  const rec = s.stopped(LIMIT, now, 61);
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).toContain("retried #82");
  expect(s.calls.agent).toBe(1);
  const saved = s.load(rec.runId);
  expect(saved.state).toBe("done");
  expect(saved.limitRetries).toBe(1);
});

test("the limit wording is matched case-insensitively; the count increments from its current value", () => {
  const s = setup();
  const rec = s.stopped("agent error: You've Hit Your weekly Opus LIMIT", now, 300, { limitRetries: 4 });
  watchRound("t", s.target, s.home, s.deps, now);
  const saved = s.load(rec.runId);
  expect(saved.state).toBe("done");
  expect(saved.limitRetries).toBe(5);
});

test("a usage-limit stop only 10 minutes old is not retried", () => {
  const s = setup();
  const rec = s.stopped(LIMIT, now, 10);
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).not.toContain("retried #");
  expect(s.calls.agent).toBe(0);
  const saved = s.load(rec.runId);
  expect(saved.state).toBe("stopped");
  expect(saved.limitRetries).toBeUndefined();
});

test("the 60 minutes run from the last stopped entry, not the first", () => {
  const s = setup();
  const rec = s.stopped(LIMIT, now, 10);
  // An earlier stop, long ago, sits before the recent one in history.
  const old = { ...rec.history.at(-1)!, at: new Date(now.getTime() - 600 * 60_000).toISOString() };
  rec.history.splice(rec.history.length - 2, 0, old);
  saveTask(rec, s.home);
  watchRound("t", s.target, s.home, s.deps, now);
  expect(s.calls.agent).toBe(0);
  expect(s.load(rec.runId).state).toBe("stopped");
});

test("a Task that already had 5 usage-limit retries is not retried", () => {
  const s = setup();
  const rec = s.stopped(LIMIT, now, 600, { limitRetries: 5 });
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).not.toContain("retried #");
  expect(s.calls.agent).toBe(0);
  const saved = s.load(rec.runId);
  expect(saved.state).toBe("stopped");
  expect(saved.limitRetries).toBe(5);
});

test("a Task stopped for any other reason is never retried, however old", () => {
  const s = setup();
  const a = s.stopped("Gate still failing", now, 5000, {}, 1);
  const b = s.stopped("Task budget of $100 used up ($100 spent)", now, 5000, {}, 2);
  const c = s.stopped("agent error: limit of turns reached", now, 5000, {}, 3); // says "limit" but not a usage limit
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).not.toContain("retried #");
  expect(s.calls.agent).toBe(0);
  for (const r of [a, b, c]) {
    const saved = s.load(r.runId);
    expect(saved.state).toBe("stopped");
    expect(saved.limitRetries).toBeUndefined();
  }
});

test("control: with only a done Task and a waiting-free target, the round retries nothing", () => {
  const s = setup();
  const rec = start("t", s.target, "7", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  expect(rec.state).toBe("done");
  s.calls.agent = 0;
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).toContain("waiting 0, resumed none");
  expect(s.calls.agent).toBe(0);
});
