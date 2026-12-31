// Sealed acceptance tests: a daily spending limit per Target stops `watch` from starting new Tasks.
// They call watchRound in-process with fake deps and a chosen `now`; spend is read from the `costUsd` of Task records.
// The Task does not name the setting, so the limit is written under several plausible names inside `caps`
// (maxDailyUsd, maxDailyBudgetUsd, dailyBudgetUsd, dailyMaxUsd, maxBudgetUsdPerDay, maxUsdPerDay, dailyLimitUsd); an
// implementation reading any one of them passes. Tasks count by the local day they started (first history entry).
// "Reached" means spent >= limit.
// NOT covered: the setting's name or its validation in config.ts (positive number, optional); the exact wording of the
// notice (any Activity line that mentions the limit/budget/day counts); the CLI exit text of `watch`; docs or README;
// a Task that started on one day and kept spending into the next; `watch --max` mixed with the limit; Azure/text intake.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { readFeed } from "./activity.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { watchRound, type Deps } from "./run.ts";
import { listTasks, saveTask, type TaskRecord } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const NOTICE = /daily|per day|spending|limit|budget/i;
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m, 0); // local time, December 2026

type Setup = { limit?: number; agentCost?: number; issues?: number[] };
function setup(o: Setup = {}) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const calls = { agent: 0 };
  const open = { issues: o.issues ?? [1, 2, 3, 4] };
  let behave: (n: number) => AgentRun = () => ok(o.agentCost ?? 0.2);
  const deps: Deps = {
    agent: (opts) => {
      calls.agent++;
      const r = behave(calls.agent);
      if (r.ok) {
        writeFileSync(join(opts.cwd, `a${calls.agent}.txt`), String(calls.agent));
        git(opts.cwd, ["add", "-A"]);
        git(opts.cwd, ["commit", "-q", "-m", "work"]);
      }
      return r;
    },
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }),
    deliver: () => "https://x/pr/1",
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => replies,
    ping: async () => [],
    load: (_i, ref) => ({ id: `issue-${ref}`, title: `Issue ${ref}`, body: `Do thing ${ref}.`, source: `github:${ref}` }),
    issues: () => open.issues.map((n) => ({ number: n, title: `Issue ${n}`, body: `Do thing ${n}.` })),
    issueState: () => "CLOSED",
    blockers: () => [],
  };
  let replies: string[] = [];
  const lim = o.limit;
  const caps: Record<string, number | undefined> = { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 };
  if (lim !== undefined) for (const k of ["maxDailyUsd", "maxDailyBudgetUsd", "dailyBudgetUsd", "dailyMaxUsd", "maxBudgetUsdPerDay", "maxUsdPerDay", "dailyLimitUsd"]) caps[k] = lim;
  const target = { path: repo, base: "main", intake: "github", pickup: "label:ready", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps } as unknown as Target;
  return {
    home, deps, target, calls, open,
    setBehave: (f: (n: number) => AgentRun) => (behave = f),
    setReplies: (r: string[]) => (replies = r),
    round: (now: Date) => watchRound("t", target, home, deps, now),
    sources: () => listTasks("t", home).map((r) => r.task.source).sort(),
    notices: () => readFeed(home, "t").filter((l) => NOTICE.test(l.replace(/^\S+ \S+ /, ""))),
  };
}

function ok(costUsd: number, question?: string): AgentRun {
  return { ok: true, reason: "", costUsd, sessionId: "s1", text: JSON.stringify({ summary: "did it", assumptions: [], ...(question ? { question } : {}) }), stdout: "{}", stderr: "" };
}

/** A finished Task of an earlier pickup, started and ended at the given local times, with a known cost. */
function seed(home: string, n: number, costUsd: number, start: Date, end = new Date(start.getTime() + 600_000)) {
  const runId = `seed-${n}`;
  const r: TaskRecord = {
    target: "t", runId, task: { id: `issue-${n}`, title: `Old ${n}`, body: "old", source: `github:${100 + n}` }, state: "done",
    branch: `lightsout/${runId}`, worktree: join(tmpdir(), `wt-${runId}`), base: "main", runDir: join(tmpdir(), `run-${runId}`), costUsd,
    history: [{ state: "intake", at: start.toISOString() }, { state: "done", at: end.toISOString() }],
  };
  saveTask(r, home);
}

test("control: with no daily limit set, a round starts every matching issue however much was spent today", () => {
  const s = setup();
  seed(s.home, 1, 500, at(30, 8));
  const r = s.round(at(30, 14));
  expect(r.started).toHaveLength(4);
  expect(s.sources().filter((x) => /^github:[1-4]$/.test(x))).toEqual(["github:1", "github:2", "github:3", "github:4"]);
  expect(s.notices()).toEqual([]);
});

test("control: spend today below the limit still starts every issue", () => {
  const s = setup({ limit: 10, agentCost: 0.2 });
  seed(s.home, 1, 4, at(30, 8));
  seed(s.home, 2, 3.5, at(30, 9)); // 7.5 spent; four new Tasks at 0.2 end at 8.3, always under 10
  const r = s.round(at(30, 14));
  expect(r.started).toHaveLength(4);
  expect(s.calls.agent).toBeGreaterThanOrEqual(4);
});

test("with the limit reached, a round picks up nothing, runs no agent, and says why in the Activity feed", () => {
  const s = setup({ limit: 7.5 });
  seed(s.home, 1, 4, at(30, 8));
  seed(s.home, 2, 3.5, at(30, 9)); // 4 + 3.5 = 7.5, exactly the limit
  const r = s.round(at(30, 14));
  expect(r.started).toEqual([]);
  expect(s.calls.agent).toBe(0);
  expect(s.sources()).toEqual(["github:101", "github:102"]);
  expect(s.notices().length).toBeGreaterThanOrEqual(1);
});

test("the notice appears once, not on every round of the same day", () => {
  const s = setup({ limit: 7.5 });
  seed(s.home, 1, 7.5, at(30, 8));
  for (const h of [10, 11, 12, 13]) s.round(at(30, h));
  expect(s.calls.agent).toBe(0);
  expect(s.notices()).toHaveLength(1);
});

test("the limit is reached mid-round: Tasks start until the spend hits it, then the rest wait", () => {
  // 4.7 spent, limit 5, each new Task costs 0.2: #1 starts at 4.7, #2 at 4.9, then 5.1 >= 5 stops #3 and #4.
  const s = setup({ limit: 5, agentCost: 0.2 });
  // New Tasks stamp their history with the real clock, so this case runs on the real local day.
  const now = new Date();
  seed(s.home, 1, 4.7, new Date(now.getTime() - 1000), now);
  const r = s.round(now);
  expect(r.started).toHaveLength(2);
  expect(s.sources().filter((x) => /^github:[1-4]$/.test(x))).toEqual(["github:1", "github:2"]);
  expect(s.notices().length).toBeGreaterThanOrEqual(1);
});

test("the next day picks up again, even though yesterday's spend was far over the limit", () => {
  const s = setup({ limit: 7.5 });
  seed(s.home, 1, 9, at(30, 8));
  expect(s.round(at(30, 14)).started).toEqual([]);
  const next = s.round(at(31, 9));
  expect(next.started).toHaveLength(4);
  expect(s.calls.agent).toBeGreaterThanOrEqual(4);
});

test("worst wrong answer: the day is the local one. Spend at 23:30 yesterday does not count at 00:10, spend at 00:30 counts at 23:30", () => {
  // Yesterday late: over the limit on the 29th, but a fresh day at 00:10 on the 30th.
  const a = setup({ limit: 5, issues: [1] });
  seed(a.home, 1, 6, at(29, 23, 30), at(29, 23, 50));
  expect(a.round(at(30, 0, 10)).started).toHaveLength(1);
  // Today early: still the same local day at 23:30, so the limit holds.
  const b = setup({ limit: 5, issues: [1] });
  seed(b.home, 1, 6, at(30, 0, 30), at(30, 0, 50));
  expect(b.round(at(30, 23, 30)).started).toEqual([]);
  expect(b.calls.agent).toBe(0);
});

test("a limit that is reached stops pickup only: a Task whose question was answered still resumes", () => {
  const s = setup({ limit: 0.15, issues: [7] });
  s.setBehave((n) => (n === 1 ? ok(0.2, "which db?") : ok(0.1)));
  const now = new Date(); // new Tasks stamp their history with the real clock
  expect(s.round(now).started).toHaveLength(1);
  const first = listTasks("t", s.home)[0];
  expect(first.state).toBe("waiting");
  expect(first.costUsd).toBeGreaterThanOrEqual(0.15); // the limit is now reached
  s.open.issues = [7, 8];
  s.setReplies(["lightsout has a question:\n\nwhich db?\n\nRisk: high\n\n<!-- lightsout -->", "use postgres"]);
  const r = s.round(new Date(now.getTime() + 60_000));
  expect(listTasks("t", s.home).find((t) => t.task.source === "github:7")?.state).toBe("done");
  expect(r.started).toEqual([]);
  expect(s.sources()).toEqual(["github:7"]);
});

test("a limit that is reached stops pickup only: a Task stopped by a network error is still retried", () => {
  const s = setup({ limit: 0.15, issues: [7] });
  s.setBehave((n) => (n === 1 ? { ok: false, reason: "ECONNRESET", costUsd: 0.2, sessionId: "s1", text: "", stdout: "", stderr: "" } : ok(0.1)));
  const now = new Date(); // new Tasks stamp their history with the real clock
  expect(s.round(now).started).toHaveLength(1);
  const first = listTasks("t", s.home)[0];
  expect(first.state).toBe("stopped");
  expect(first.costUsd).toBeGreaterThanOrEqual(0.15);
  s.open.issues = [7, 8];
  const r = s.round(new Date(now.getTime() + 15 * 60_000)); // past the 10-minute network wait
  expect(listTasks("t", s.home).find((t) => t.task.source === "github:7")?.state).toBe("done");
  expect(r.started).toEqual([]);
  expect(s.sources()).toEqual(["github:7"]);
});
