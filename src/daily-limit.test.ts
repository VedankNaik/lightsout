import { expect, test } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bookDay, spentOnDay, localDay, type TaskRecord } from "./task.ts";
import { Target } from "./config.ts";

const rec = (o: Partial<TaskRecord>) => ({ history: [{ state: "intake", at: new Date(2026, 11, 30, 10).toISOString() }], costUsd: 0, ...o }) as unknown as TaskRecord;

test("maxDailyUsd is optional", () => {
  expect(Target.parse({ path: "x" }).caps.maxDailyUsd).toBeUndefined();
  expect(Target.parse({ path: "x", caps: { maxDailyUsd: 20 } }).caps.maxDailyUsd).toBe(20);
});

test("booking splits cost by local day, older cost goes to the start day", () => {
  const r = rec({ costUsd: 5 });
  bookDay(r, 2, new Date(2026, 11, 31, 9));
  expect(spentOnDay(r, "2026-12-30")).toBe(3);
  expect(spentOnDay(r, "2026-12-31")).toBe(2);
  expect(localDay(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
});

test("a record without a ledger counts on its start day only", () => {
  const r = rec({ costUsd: 4 });
  expect(spentOnDay(r, "2026-12-30")).toBe(4);
  expect(spentOnDay(r, "2026-12-31")).toBe(0);
});

// --- the round ---
import { mkdtempSync as mk, readFileSync, existsSync } from "node:fs";
import { git } from "./git.ts";
import { saveTask } from "./task.ts";
import { activityFile } from "./activity.ts";
import { watchRound, type Deps } from "./run.ts";
import { vi } from "vitest";

function round() {
  const repo = mk(join(tmpdir(), "lightsout-"));
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = mk(join(tmpdir(), "lightsout-"));
  const calls = { started: 0 };
  const deps = {
    issues: () => [{ number: 7, title: "t", body: "b" }],
    blockers: () => [],
    issueState: () => "CLOSED",
    comments: () => [],
    post: () => "1",
    ping: async () => [],
    load: () => { calls.started++; throw new Error("would start"); },
  } as unknown as Deps;
  const target = Target.parse({ path: repo, intake: "github", pickup: "label:ready", notify: [], caps: { maxDailyUsd: 5 } });
  saveTask({ target: "t", runId: "r1", task: { id: "i", title: "x", body: "", source: "github:1" }, state: "done", branch: "b", worktree: "w", base: "main", runDir: "d", costUsd: 6, costByDay: { "2026-12-30": 6 }, history: [{ state: "done", at: new Date(2026, 11, 30, 10).toISOString() }] } as unknown as TaskRecord, home);
  return { home, deps, target, calls };
}

test("with the daily limit reached a round picks up nothing and says why once; the next day it picks up again", () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    const s = round();
    const day1 = new Date(2026, 11, 30, 12);
    watchRound("t", s.target, s.home, s.deps, day1);
    watchRound("t", s.target, s.home, s.deps, new Date(2026, 11, 30, 13));
    expect(s.calls.started).toBe(0);
    const feed = readFileSync(activityFile(s.home, "t"), "utf8");
    expect(feed.match(/daily limit/g)).toHaveLength(1);
    watchRound("t", s.target, s.home, s.deps, new Date(2026, 11, 31, 8));
    expect(s.calls.started).toBe(1);
  } finally {
    log.mockRestore();
  }
});
