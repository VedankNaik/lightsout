// Sealed acceptance tests: watchRound retries Tasks stopped by a network error after 10 minutes,
// sharing one counter (autoRetries, falling back to an old limitRetries) and the cap of 5 with usage-limit retries.
// Not covered: the exact wording of the round line beyond "retried #N", retry's own behaviour,
// a retry that throws, several Tasks in one round, and the `pnpm lightsout retry` CLI.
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
  const load = (runId: string) => loadTaskRecord("t", runId, home) as ReturnType<typeof loadTaskRecord> & { limitRetries?: number; autoRetries?: number };
  return { home, deps, target, calls, stopped, load };
}

const now = new Date(2026, 11, 13, 9, 0, 0);
const DNS = "delivery failed: fatal: unable to access 'https://github.com/VedankNaik/lightsout/': Could not resolve host: github.com";

test("a Task stopped by 'Could not resolve host' 15 minutes ago is retried, carried on, and autoRetries becomes 1", () => {
  const s = setup();
  const rec = s.stopped(DNS, now, 15, {}, 93);
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).toContain("retried #93");
  expect(s.calls.agent).toBe(1);
  const saved = s.load(rec.runId);
  expect(saved.state).toBe("done");
  expect(saved.autoRetries).toBe(1);
});

test("the same network stop only 5 minutes old is not retried", () => {
  const s = setup();
  const rec = s.stopped(DNS, now, 5, {}, 93);
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).not.toContain("retried #");
  expect(s.calls.agent).toBe(0);
  const saved = s.load(rec.runId);
  expect(saved.state).toBe("stopped");
  expect(saved.autoRetries).toBeUndefined();
});

test("the 10 minutes run from the last stopped entry, not the first", () => {
  const s = setup();
  const rec = s.stopped(DNS, now, 5, {}, 93);
  const old = { ...rec.history.at(-1)!, at: new Date(now.getTime() - 600 * 60_000).toISOString() };
  rec.history.splice(rec.history.length - 2, 0, old);
  saveTask(rec, s.home);
  watchRound("t", s.target, s.home, s.deps, now);
  expect(s.calls.agent).toBe(0);
  expect(s.load(rec.runId).state).toBe("stopped");
});

const PHRASES: [string, string][] = [
  ["agent error: getaddrinfo enotfound api.anthropic.com", "ENOTFOUND"],
  ["agent error: read ECONNRESET", "ECONNRESET"],
  ["agent error: connect etimedout 160.79.104.10:443", "ETIMEDOUT"],
  ["agent error: getaddrinfo EAI_AGAIN api.anthropic.com", "EAI_AGAIN"],
  ["agent error: API Error: Can't reach the API server — check your internet or DNS", "Can't reach"],
  ["agent error: API Error: CAN'T REACH THE API SERVER", "Can't reach, upper case"],
  ["comment failed: error connecting to api.github.com", "error connecting to"],
  ["delivery failed: Connection timed out after 30000 milliseconds", "Connection timed out"],
  ["delivery failed: fatal: unable to access 'https://github.com/x/y/': The requested URL returned error", "unable to access 'https://"],
];

test.each(PHRASES)("a stop saying %s (%s) 11 minutes ago is retried", (reason) => {
  const s = setup();
  const rec = s.stopped(reason, now, 11, {}, 82);
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).toContain("retried #82");
  const saved = s.load(rec.runId);
  expect(saved.state).toBe("done");
  expect(saved.autoRetries).toBe(1);
});

test("a usage-limit stop still waits 60 minutes: 30 minutes old is not retried, 61 is", () => {
  const s = setup();
  const young = s.stopped(LIMIT, now, 30, {}, 1);
  const aged = s.stopped(LIMIT, now, 61, {}, 2);
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).toContain("retried #2");
  expect(line).not.toContain("#1");
  expect(s.load(young.runId).state).toBe("stopped");
  const saved = s.load(aged.runId);
  expect(saved.state).toBe("done");
  expect(saved.autoRetries).toBe(1);
});

test("a retry counts up from an existing autoRetries; the 5th is the last", () => {
  const s = setup();
  const rec = s.stopped(DNS, now, 20, { autoRetries: 4 }, 93);
  watchRound("t", s.target, s.home, s.deps, now);
  expect(s.load(rec.runId).autoRetries).toBe(5);
});

test("an old record with limitRetries 3 and no autoRetries is carried on to autoRetries 4", () => {
  const s = setup();
  const rec = s.stopped(DNS, now, 20, { limitRetries: 3 }, 93);
  watchRound("t", s.target, s.home, s.deps, now);
  const saved = s.load(rec.runId);
  expect(saved.state).toBe("done");
  expect(saved.autoRetries).toBe(4);
});

test("a Task with autoRetries 5 is not retried, network or usage limit", () => {
  const s = setup();
  const a = s.stopped(DNS, now, 600, { autoRetries: 5 }, 1);
  const b = s.stopped(LIMIT, now, 600, { autoRetries: 5 }, 2);
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).not.toContain("retried #");
  expect(s.calls.agent).toBe(0);
  for (const r of [a, b]) {
    const saved = s.load(r.runId);
    expect(saved.state).toBe("stopped");
    expect(saved.autoRetries).toBe(5);
  }
});

test("a network-stopped Task whose old record has limitRetries 5 is not retried", () => {
  const s = setup();
  const rec = s.stopped(DNS, now, 600, { limitRetries: 5 }, 93);
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).not.toContain("retried #");
  expect(s.calls.agent).toBe(0);
  expect(s.load(rec.runId).state).toBe("stopped");
});

test("autoRetries wins over a stale limitRetries when both are present", () => {
  const s = setup();
  const rec = s.stopped(DNS, now, 20, { autoRetries: 1, limitRetries: 5 }, 93);
  watchRound("t", s.target, s.home, s.deps, now);
  const saved = s.load(rec.runId);
  expect(saved.state).toBe("done");
  expect(saved.autoRetries).toBe(2);
});

test("'Gate still failing after the repair rounds' is never retried, however old", () => {
  const s = setup();
  const rec = s.stopped("Gate still failing after the repair rounds", now, 5000, {}, 82);
  const other = s.stopped("agent error: max turns reached", now, 5000, {}, 83);
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).not.toContain("retried #");
  expect(s.calls.agent).toBe(0);
  expect(s.load(rec.runId).state).toBe("stopped");
  expect(s.load(other.runId).state).toBe("stopped");
});

test("control: a done Task and nothing stopped means the round retries nothing", () => {
  const s = setup();
  const rec = start("t", s.target, "7", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  expect(rec.state).toBe("done");
  s.calls.agent = 0;
  const { line } = watchRound("t", s.target, s.home, s.deps, now);
  expect(line).toContain("waiting 0, resumed none");
  expect(s.calls.agent).toBe(0);
});
