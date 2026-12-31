// Acceptance tests: one unreadable Task record must not break the Target.
// Covers: listTasks and statusLines skipping a truncated or schema-mismatched record and naming its path in a warning;
// watchRound pausing pickup for the whole Target while such a file is there (and resuming once it is removed);
// the saved record carrying a numeric schema version, and a record without one still loading.
// NOT covered: the atomic temp-file-and-rename write of saveTask (already in place, not observable here without a crash);
// the exact warning wording or which stream it goes to (console.log/warn/error are all accepted); the name of the version
// field (any key containing "version" with a number); migrating an old version; `report` output; the Activity feed.
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { watchRound, type Deps } from "./run.ts";
import { listTasks, saveTask, statusLines, type TaskRecord } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});
afterEach(() => vi.restoreAllMocks());

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const rec = (runId: string, n: number, state: TaskRecord["state"] = "done"): TaskRecord => ({
  target: "t",
  runId,
  task: { id: `issue-${n}`, title: `Issue ${n}`, body: `Body of ${n}`, source: `github:${n}` },
  state,
  branch: `lightsout/${runId}`,
  worktree: join(tmpdir(), `wt-${runId}`),
  base: "main",
  runDir: join(tmpdir(), `run-${runId}`),
  costUsd: 0.5,
  history: [{ state: "intake", at: "2026-12-01T10:00:00.000Z" }, { state, at: "2026-12-01T10:05:00.000Z" }],
});
const dir = (home: string) => join(home, "tasks", "t");
const spyOutput = () => {
  const lines: string[] = [];
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
  return lines;
};

/** A home with two good records and, when asked, a file that cannot be read. */
function homeWith(bad?: "truncated" | "schema") {
  const home = tmp();
  saveTask(rec("20261201-a", 1), home);
  saveTask(rec("20261202-b", 2), home);
  const badPath = join(dir(home), "20261201-z.json");
  if (bad === "truncated") writeFileSync(badPath, JSON.stringify(rec("20261201-z", 3), null, 2).slice(0, 140)); // cut mid-write
  if (bad === "schema") writeFileSync(badPath, JSON.stringify({ runId: "20261201-z", state: "retired-state", title: "old shape" }));
  return { home, badPath };
}

test("control: with no bad record, every Task is listed and nothing is warned", () => {
  const { home } = homeWith();
  const out = spyOutput();
  expect(listTasks("t", home).map((r) => r.runId)).toEqual(["20261201-a", "20261202-b"]);
  expect(out).toEqual([]);
});

test("a half-written record is skipped, the others are listed in order, and the warning names the file", () => {
  const { home, badPath } = homeWith("truncated");
  const out = spyOutput();
  const listed = listTasks("t", home);
  expect(listed.map((r) => r.runId)).toEqual(["20261201-a", "20261202-b"]);
  expect(out.join("\n")).toContain(badPath);
});

test("a record that no longer matches the schema is skipped and named too", () => {
  const { home, badPath } = homeWith("schema");
  const out = spyOutput();
  expect(listTasks("t", home).map((r) => r.runId)).toEqual(["20261201-a", "20261202-b"]);
  expect(out.join("\n")).toContain(badPath);
});

test("listing all Targets (no target given) also survives a bad record in one of them", () => {
  const { home, badPath } = homeWith("truncated");
  const other = { ...rec("20261203-c", 4), target: "u" };
  saveTask(other, home);
  const out = spyOutput();
  expect(listTasks(undefined, home).map((r) => r.runId)).toEqual(["20261201-a", "20261202-b", "20261203-c"]);
  expect(out.join("\n")).toContain(badPath);
});

test("status still lists the open Tasks when another record is unreadable", () => {
  const { home } = homeWith("truncated");
  saveTask(rec("20261204-d", 5, "waiting"), home);
  spyOutput();
  const lines = statusLines("t", home);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain("20261204-d");
});

test("the unreadable file is left where it is, not deleted or rewritten", () => {
  const { home, badPath } = homeWith("truncated");
  const before = readFileSync(badPath, "utf8");
  spyOutput();
  listTasks("t", home);
  expect(readFileSync(badPath, "utf8")).toBe(before);
  expect(readdirSync(dir(home)).sort()).toEqual(["20261201-a.json", "20261201-z.json", "20261202-b.json"]);
});

// --- pickup pauses for the whole Target ---
const ok = (): AgentRun => ({ ok: true, reason: "", costUsd: 0.1, sessionId: "s1", text: JSON.stringify({ summary: "did it", assumptions: [] }), stdout: "{}", stderr: "" });
function pickupSetup(bad?: "truncated") {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const { home, badPath } = homeWith(bad);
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
    load: (_i, ref) => ({ id: `issue-${ref}`, title: `Issue ${ref}`, body: `Body ${ref}`, source: `github:${ref}` }),
    // #3 is the issue the unreadable record belonged to; #9 is new work.
    issues: () => [{ number: 3, title: "Issue 3", body: "b" }, { number: 9, title: "Issue 9", body: "b" }],
    issueState: () => "CLOSED",
    blockers: () => [],
  };
  const target = { path: repo, base: "main", intake: "github", pickup: "label:ready", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 } } as Target;
  return { home, badPath, deps, target, calls };
}
const now = new Date(2026, 11, 13, 9, 0, 0);

test("control: with no bad record, pickup starts both open issues", () => {
  const s = pickupSetup();
  spyOutput();
  const r = watchRound("t", s.target, s.home, s.deps, now);
  expect(s.calls.agent).toBeGreaterThanOrEqual(2);
  expect(r.started).toHaveLength(2);
  expect(listTasks("t", s.home).map((x) => x.task.source).sort()).toEqual(["github:1", "github:2", "github:3", "github:9"]);
});

test("with an unreadable record, watch starts nothing: not #3 again, and not the unrelated #9 either", () => {
  const s = pickupSetup("truncated");
  const out = spyOutput();
  const r = watchRound("t", s.target, s.home, s.deps, now);
  expect(r.started).toEqual([]);
  expect(s.calls.agent).toBe(0);
  expect(readdirSync(dir(s.home)).sort()).toEqual(["20261201-a.json", "20261201-z.json", "20261202-b.json"]);
  expect(out.join("\n")).toContain(s.badPath);
});

test("once the bad file is removed, pickup resumes", () => {
  const s = pickupSetup("truncated");
  spyOutput();
  watchRound("t", s.target, s.home, s.deps, now);
  expect(s.calls.agent).toBe(0);
  rmSync(s.badPath);
  const r = watchRound("t", s.target, s.home, s.deps, new Date(now.getTime() + 60_000));
  expect(r.started).toHaveLength(2);
});

// --- schema version ---
const versionOf = (o: Record<string, unknown>) => Object.entries(o).find(([k]) => /version/i.test(k));

test("a saved record carries a numeric schema version, and still loads", () => {
  const home = tmp();
  saveTask(rec("20261201-a", 1), home);
  const onDisk = JSON.parse(readFileSync(join(dir(home), "20261201-a.json"), "utf8"));
  const v = versionOf(onDisk);
  expect(v).toBeDefined();
  expect(typeof v![1]).toBe("number");
  expect(listTasks("t", home).map((r) => r.runId)).toEqual(["20261201-a"]);
});

test("control: a record written before versions existed (no version field) still loads", () => {
  const home = tmp();
  mkdirSync(dir(home), { recursive: true });
  const old = rec("20261101-o", 7);
  writeFileSync(join(dir(home), "20261101-o.json"), JSON.stringify(old, null, 2));
  const out = spyOutput();
  expect(listTasks("t", home).map((r) => r.runId)).toEqual(["20261101-o"]);
  expect(out).toEqual([]);
});
