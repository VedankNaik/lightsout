// Sealed acceptance tests: "Blocked by" formats and native dependency links stop a blocked ticket from starting.
// Not covered: the real `gh api` call behind openBlockers (a fake `blockers` dep stands in), Azure Boards tickets,
// the exact wording of the stop message, a ticket provider taking over the dependency read (#171), and how
// blockers are shown in reports.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test, vi } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { blockersOf } from "./intake.ts";
import { listTasks } from "./task.ts";
import { start, watchRound, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

// --- blockersOf: text formats ---
const sorted = (b: string) => [...blockersOf(b)].sort((x, y) => x - y);

test("'Blocked by #12, #13' finds both (control)", () => {
  expect(sorted("Some intro.\n\nBlocked by #12, #13\n")).toEqual([12, 13]);
});

test("'Blocked by #12 and #13' finds both", () => {
  expect(sorted("Blocked by #12 and #13")).toEqual([12, 13]);
});

test("'Blocked by: #12' finds 12, with any case", () => {
  expect(sorted("blocked by: #12")).toEqual([12]);
  expect(sorted("Blocked By: #7, #9")).toEqual([7, 9]);
});

test("a '## Blocked by' heading with a list finds each item", () => {
  const body = "## Problem\n\nSee #5 for background.\n\n## Blocked by\n\n- #12\n- #13\n";
  expect(sorted(body)).toEqual([12, 13]);
});

test("a heading's list stops at the next heading: later references are not blockers", () => {
  const body = ["## Blocked by", "", "- #12", "", "## Notes", "", "- #99", "Related to #100 and #101.", "", "## Done when", "- fixed in #102"].join("\n");
  expect(sorted(body)).toEqual([12]);
});

test("a heading with a list but a trailing section of references gives only the list, even at the end of the body", () => {
  expect(sorted("## Blocked by\n- #3\n- #4\n### Later\n- #5")).toEqual([3, 4]);
});

test("references that are not under a Blocked by line give none (control)", () => {
  expect(blockersOf("Relates to #12 and #13.\n\n## Context\n- #14\n")).toEqual([]);
  expect(blockersOf("No dependencies at all.")).toEqual([]);
});

test("'Blocked by' with 'and' does not pull in a number after the sentence ends", () => {
  expect(sorted("Blocked by #12 and #13.\nAlso see #14.")).toEqual([12, 13]);
});

// --- pickup and start with native dependency links ---
const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const ok = (): AgentRun => ({ ok: true, reason: "", costUsd: 0.1, sessionId: "s1", text: JSON.stringify({ summary: "did it", assumptions: [] }), stdout: "{}", stderr: "" });

function setup(native: () => number[], bodies: Record<number, string>) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const calls = { agent: 0 };
  const deps: Deps = {
    agent: (opts) => {
      calls.agent++;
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
    load: (_i, ref) => ({ id: `issue-${ref}`, title: `Issue ${ref}`, body: `# Issue ${ref}\n\n${bodies[Number(ref)] ?? ""}`, source: `github:${ref}` }),
    issues: () => Object.entries(bodies).map(([n, body]) => ({ number: Number(n), title: `Issue ${n}`, body })),
    issueState: (_c, n) => (n === 50 ? "OPEN" : "CLOSED"),
    blockers: native,
  };
  // No `github` setting on purpose.
  const target = { path: repo, base: "main", intake: "github", pickup: "label:ready", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 } } as Target;
  return { home, deps, target, calls };
}

test("a Target without a github setting does not start an issue with an open native dependency", () => {
  const s = setup(() => [40], { 7: "Plain ticket." });
  expect(() => start("t", s.target, "7", s.home, s.deps)).toThrow(/#40/);
  expect(listTasks("t", s.home)).toEqual([]);
});

test("pickup skips an issue with an open native dependency quietly, without a record or agent run", () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    const s = setup(() => [40], { 7: "Plain ticket." });
    const r = watchRound("t", s.target, s.home, s.deps, new Date(2026, 11, 13, 9, 0, 0));
    expect(r.started).toEqual([]);
    expect(s.calls.agent).toBe(0);
    expect(listTasks("t", s.home)).toEqual([]);
    expect(log).not.toHaveBeenCalledWith(expect.stringMatching(/pickup/));
  } finally {
    log.mockRestore();
  }
});

test("pickup skips an issue blocked by an open 'Blocked by: #50' text line, quietly", () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    const s = setup(() => [], { 8: "Blocked by: #50" });
    const r = watchRound("t", s.target, s.home, s.deps, new Date(2026, 11, 13, 9, 0, 0));
    expect(r.started).toEqual([]);
    expect(s.calls.agent).toBe(0);
    expect(log).not.toHaveBeenCalledWith(expect.stringMatching(/pickup/));
  } finally {
    log.mockRestore();
  }
});

test("a blocked issue is tried again next round and starts once its dependency is closed; others are not held back", () => {
  let open = [40];
  const s = setup(() => open, { 7: "Plain ticket." });
  const t0 = new Date(2026, 11, 13, 9, 0, 0);
  expect(watchRound("t", s.target, s.home, s.deps, t0).started).toEqual([]);
  open = [];
  const r = watchRound("t", s.target, s.home, s.deps, new Date(t0.getTime() + 60_000));
  expect(r.started.length).toBe(1);
  expect(s.calls.agent).toBe(1);
  expect(listTasks("t", s.home).map((x) => x.task.source)).toEqual(["github:7"]);
});

test("an unblocked issue still starts with no native dependencies (control)", () => {
  const s = setup(() => [], { 7: "## Blocked by\n\n- #12\n\n## Notes\n\n- #50" });
  const r = watchRound("t", s.target, s.home, s.deps, new Date(2026, 11, 13, 9, 0, 0));
  expect(r.started.length).toBe(1);
  expect(s.calls.agent).toBe(1);
});
