// Covers: statusLines reads each Target's activity feed file once per call (not once per open Task), and still
//   reports each Run's own newest Activity (or none) correctly; a single-Task control keeps its exact line.
// Does not cover: the lastActivity signature, the rolled-over `.1.log` file, feeds over 5 MB, `follow`'s own loop,
//   or reads done through anything other than readFileSync.
import { appendFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";

const reads = vi.hoisted(() => ({ paths: [] as string[] }));
vi.mock("node:fs", async (orig) => {
  const actual = await orig<typeof import("node:fs")>();
  return {
    ...actual,
    readFileSync: ((p: unknown, ...rest: unknown[]) => {
      reads.paths.push(String(p));
      return (actual.readFileSync as (...a: unknown[]) => unknown)(p, ...rest);
    }) as typeof actual.readFileSync,
  };
});

const { appendActivity } = await import("./activity.ts");
const { saveTask, statusLines } = await import("./task.ts");

beforeEach(() => {
  reads.paths = [];
});

const t0 = new Date(2026, 11, 13, 10, 0, 0);
const now = new Date(2026, 11, 13, 12, 0, 0).getTime();
const feedReads = (target: string) => reads.paths.filter((p) => /activity-/.test(p) && p.includes(`activity-${target}.log`)).length;

function task(home: string, target: string, runId: string) {
  const n = runId[0];
  saveTask(
    {
      target, runId, task: { id: n, title: `Title ${n}`, body: "", source: "file:x.md" }, state: "waiting",
      branch: "b", worktree: "w", base: "main", runDir: join(home, "runs", runId), costUsd: 0,
      history: [{ state: "waiting", at: t0.toISOString() }],
    },
    home,
  );
}

test("control: one open Task keeps its exact line with its last Activity", () => {
  const home = mkdtempSync(join(tmpdir(), "status-"));
  task(home, "a", "1-a");
  appendActivity(home, "a", "src 1-a Read x", new Date(2026, 11, 13, 11, 59, 0));
  appendActivity(home, "a", "src 1-a Bash z", new Date(2026, 11, 13, 11, 59, 50));
  expect(statusLines("a", home, now)).toEqual(["a 1-a waiting 2h Title 1 (2h old) | last activity 10s ago: Bash z"]);
});

test("four open Tasks on one Target read its feed once, and each keeps its own last Activity", () => {
  const home = mkdtempSync(join(tmpdir(), "status-"));
  for (const id of ["1-a", "2-b", "3-c", "4-d"]) task(home, "a", id);
  // 1-a is both first and last in the file; 3-c has no line; 4-d's line is the file's very last.
  appendActivity(home, "a", "src 1-a Read x", new Date(2026, 11, 13, 11, 59, 30));
  appendActivity(home, "a", "src 2-b Edit y", new Date(2026, 11, 13, 11, 55, 0));
  appendActivity(home, "a", "src 1-a Bash z", new Date(2026, 11, 13, 11, 59, 50));
  appendActivity(home, "a", "src 2-b Bash pnpm test", new Date(2026, 11, 13, 11, 58, 0));
  appendActivity(home, "a", "src 4-d -> build", new Date(2026, 11, 13, 11, 0, 0));
  reads.paths = [];
  expect(statusLines("a", home, now)).toEqual([
    "a 1-a waiting 2h Title 1 (2h old) | last activity 10s ago: Bash z",
    "a 2-b waiting 2h Title 2 (2h old) | last activity 2m ago: Bash pnpm test",
    "a 3-c waiting 2h Title 3 (2h old)",
    "a 4-d waiting 2h Title 4 (2h old) | last activity 1h ago: -> build",
  ]);
  expect(feedReads("a")).toBe(1);
});

test("with two Targets each feed is read once, and a Run never gets the other Target's Activity", () => {
  const home = mkdtempSync(join(tmpdir(), "status-"));
  mkdirSync(home, { recursive: true });
  for (const id of ["1-a", "2-b", "3-c"]) task(home, "a", id);
  for (const id of ["5-e", "6-f"]) task(home, "b", id);
  appendActivity(home, "a", "src 1-a in a", new Date(2026, 11, 13, 11, 59, 0));
  appendActivity(home, "a", "src 3-c in a", new Date(2026, 11, 13, 11, 58, 0));
  appendActivity(home, "b", "src 5-e in b", new Date(2026, 11, 13, 11, 59, 30));
  // a line for 2-b exists only in b's feed: it must not show on a's Task 2-b
  appendActivity(home, "b", "src 2-b stray", new Date(2026, 11, 13, 11, 59, 40));
  reads.paths = [];
  expect(statusLines(undefined, home, now)).toEqual([
    "a 1-a waiting 2h Title 1 (2h old) | last activity 1m ago: in a",
    "a 2-b waiting 2h Title 2 (2h old)",
    "a 3-c waiting 2h Title 3 (2h old) | last activity 2m ago: in a",
    "b 5-e waiting 2h Title 5 (2h old) | last activity 30s ago: in b",
    "b 6-f waiting 2h Title 6 (2h old)",
  ]);
  expect(feedReads("a")).toBe(1);
  expect(feedReads("b")).toBe(1);
});

test("a large feed with many Runs is still read once", () => {
  const home = mkdtempSync(join(tmpdir(), "status-"));
  const ids = Array.from({ length: 10 }, (_, i) => `${i}-r`);
  for (const id of ids) task(home, "a", id);
  const lines = ids.flatMap((id) => Array.from({ length: 200 }, (_, k) => `2026-12-13 11:${String(10 + (k % 50)).padStart(2, "0")}:00 src ${id} step ${k}\n`));
  appendFileSync(join(home, "activity-a.log"), lines.join(""));
  reads.paths = [];
  const out = statusLines("a", home, now);
  expect(out).toHaveLength(10);
  expect(out[3]).toBe("a 3-r waiting 2h Title 3 (2h old) | last activity 1m ago: step 199");
  expect(feedReads("a")).toBe(1);
});
