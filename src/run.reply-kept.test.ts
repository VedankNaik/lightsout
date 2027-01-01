// Acceptance tests for: a person's reply survives a failed resumed call (build and plan).
// Not covered: the sealed-repair, sync and verify-repair paths (they already keep `a.sessionId ?? rec.sessionId`),
// the exact wording of freshPrompt, and the 60-minute watch timing of the auto-retry (see run.test.ts).
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { advance, resume, retry, start, type Deps } from "./run.ts";
import { loadTaskRecord } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const result = (extra = {}) => JSON.stringify({ summary: "did it", assumptions: [], ...extra });
const ok = (text: string, sessionId: string | undefined = "s1"): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId, text, stdout: "{}", stderr: "" });
const failed = (reason: string, sessionId?: string): AgentRun => ({ ok: false, reason, costUsd: 0, sessionId, text: "", stdout: "{}", stderr: "" });
const LIMIT = "agent error: You've hit your 5-hour limit · resets 3am";

function setup(planGate = false) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const deps: Deps = {
    agent: () => ok(result()),
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }),
    deliver: () => "https://x/pr/1",
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (_i, ref) => ({ id: `issue-${ref}`, title: ref, body: ref, source: `github:${ref}` }),
    issues: () => [],
    issueState: () => "CLOSED",
  } as Deps;
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, stallMinutes: 15, repairRounds: 0 } } as Target;
  return { home, deps, target };
}

const commit = (cwd: string) => {
  writeFileSync(join(cwd, "a.txt"), "a");
  git(cwd, ["add", "-A"]);
  git(cwd, ["commit", "-q", "-m", "work"]);
};

for (const [name, secondSession] of [["a timeout or spawn error returns no session", undefined], ["the failed call returns a session id", "s1"]] as const) {
  test(`build: ${name}; retry resumes session s1 with the reply`, () => {
    const s = setup();
    const rec = start("t", s.target, "Add a thing", s.home, s.deps);
    s.deps.agent = () => ok(result({ question: "which db?" }), "s1");
    expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("waiting");

    s.deps.agent = () => failed(LIMIT, secondSession);
    expect(advance(resume(rec, s.target, "use sqlite", s.home, s.deps), s.target, s.home, s.deps).outcome).toBe("failed");
    const stopped = loadTaskRecord("t", rec.runId, s.home);
    expect(stopped.state).toBe("stopped");
    expect(stopped.reply).toBe("use sqlite");
    expect(stopped.sessionId).toBe("s1");

    const seen: { prompt: string; resume?: string }[] = [];
    s.deps.agent = (opts) => {
      seen.push({ prompt: opts.prompt, resume: opts.resume });
      commit(opts.cwd);
      return ok(result(), "s1");
    };
    const again = advance(retry(loadTaskRecord("t", rec.runId, s.home), s.target, s.home, s.deps), s.target, s.home, s.deps);
    expect(again.outcome).toBe("committed");
    expect(seen).toHaveLength(1);
    expect(seen[0].resume).toBe("s1");
    expect(seen[0].prompt).toContain("use sqlite");
    expect(seen[0].prompt).not.toBe(`Add a thing`);
    const done = loadTaskRecord("t", rec.runId, s.home);
    expect(done.state).toBe("done");
    expect(done.reply).toBeUndefined(); // cleared once a call succeeds
  });
}

test("build: when the session is gone on the retry, the fresh prompt carries the question and the reply", () => {
  const s = setup();
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  s.deps.agent = () => ok(result({ question: "which db?" }), "s1");
  advance(rec, s.target, s.home, s.deps);
  s.deps.agent = () => failed(LIMIT);
  advance(resume(rec, s.target, "use sqlite", s.home, s.deps), s.target, s.home, s.deps);

  const seen: { prompt: string; resume?: string }[] = [];
  s.deps.agent = (opts) => {
    seen.push({ prompt: opts.prompt, resume: opts.resume });
    if (opts.resume) return { ...failed("exit 1, no JSON result"), stderr: `No conversation found with session ID: ${opts.resume}` };
    commit(opts.cwd);
    return ok(result(), "s2");
  };
  const out = advance(retry(loadTaskRecord("t", rec.runId, s.home), s.target, s.home, s.deps), s.target, s.home, s.deps);
  expect(out.outcome).toBe("committed");
  expect(seen.map((c) => c.resume)).toEqual(["s1", undefined]);
  expect(seen[1].prompt).toContain("which db?");
  expect(seen[1].prompt).toContain("use sqlite");
});

test("plan: a failed re-plan keeps the reply and the session; retry resumes it with the reply", () => {
  const s = setup(true);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  s.deps.agent = () => ok("plan one", "p1");
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("waiting");

  s.deps.agent = () => failed(LIMIT);
  expect(advance(resume(rec, s.target, "use sqlite please", s.home, s.deps), s.target, s.home, s.deps).outcome).toBe("failed");
  const stopped = loadTaskRecord("t", rec.runId, s.home);
  expect(stopped.reply).toBe("use sqlite please");
  expect(stopped.sessionId).toBe("p1");

  const seen: { prompt: string; resume?: string; plan?: boolean }[] = [];
  s.deps.agent = (opts) => {
    seen.push({ prompt: opts.prompt, resume: opts.resume, plan: opts.plan });
    return ok("plan two", "p1");
  };
  expect(advance(retry(loadTaskRecord("t", rec.runId, s.home), s.target, s.home, s.deps), s.target, s.home, s.deps).outcome).toBe("waiting");
  expect(seen).toEqual([{ prompt: "use sqlite please", resume: "p1", plan: true }]);
});

test("control: a resumed call that succeeds clears the reply and takes the new session id", () => {
  const s = setup();
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  s.deps.agent = () => ok(result({ question: "which db?" }), "s1");
  advance(rec, s.target, s.home, s.deps);
  s.deps.agent = (opts) => (commit(opts.cwd), ok(result(), "s2"));
  expect(advance(resume(rec, s.target, "use sqlite", s.home, s.deps), s.target, s.home, s.deps).outcome).toBe("committed");
  const done = loadTaskRecord("t", rec.runId, s.home);
  expect(done.reply).toBeUndefined();
  expect(done.sessionId).toBe("s2");
});
