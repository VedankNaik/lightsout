import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { outcomeLines } from "./report.ts";
import { saveTask, type TaskRecord } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const NOW = Date.parse("2026-12-15T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const rec = (id: string, extra: Partial<TaskRecord>, age = 1): TaskRecord =>
  ({ target: "t", runId: id, task: { id, title: id, body: "", source: "text" }, state: "done", branch: "b", worktree: "w", base: "main", runDir: "r", costUsd: 0, history: [{ state: "intake", at: daysAgo(age) }], ...extra }) as TaskRecord;
const targetAt = (path: string) => ({ path, base: "main" }) as unknown as Target;

test("counts, cost per merged Task, and leaves out old Tasks", () => {
  const home = tmp();
  saveTask(rec("1", { merged: true, costUsd: 0.4 }), home);
  saveTask(rec("2", { merged: true, costUsd: 0.6 }), home);
  saveTask(rec("3", { mergeHeld: "touches src/gate.ts", costUsd: 1 }), home);
  saveTask(rec("4", { state: "stopped", reason: "Task budget of $6 used up", costUsd: 2 }), home);
  saveTask(rec("5", { merged: true, costUsd: 9 }, 40), home);
  const lines = outcomeLines("t", targetAt(tmp()), home, NOW, 30);
  expect(lines[0]).toBe("Tasks 4: merged 2, held 1, stopped 1, other 0");
  expect(lines[1]).toBe("cost $4.00 total, $0.50 per merged Task, $3.00 on Tasks that didn't merge");
  expect(lines.some((l) => l.startsWith("held 1: touches src/gate.ts"))).toBe(true);
  expect(lines.some((l) => l.startsWith("stopped 1: Task budget of $6 used up"))).toBe(true);
  expect(lines.some((l) => l.startsWith("waited"))).toBe(false);
});

test("no Tasks in the window", () => {
  expect(outcomeLines("t", targetAt(tmp()), tmp(), NOW, 30)).toEqual(["no Tasks in the last 30 days"]);
});

test("a git revert of the merge commit counts; no revert does not", () => {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "base"]);
  git(repo, ["checkout", "-q", "-b", "task"]);
  writeFileSync(join(repo, "a.txt"), "x");
  git(repo, ["add", "a.txt"]);
  git(repo, ["commit", "-q", "-m", "work"]);
  const head = git(repo, ["rev-parse", "HEAD"]);
  git(repo, ["checkout", "-q", "main"]);
  git(repo, ["merge", "-q", "--no-ff", "task", "-m", "merge task"]);
  const home = tmp();
  saveTask(rec("1", { merged: true, head }), home);
  expect(outcomeLines("t", targetAt(repo), home, NOW)).toContain("reverted 0 of 1 merged (0%)");
  git(repo, ["revert", "-m", "1", "--no-edit", "HEAD"]);
  expect(outcomeLines("t", targetAt(repo), home, NOW)).toContain("reverted 1 of 1 merged (100%)");
});

test("a timed-out call's cost is shown as unknown, not as plain dollars", () => {
  const home = tmp();
  saveTask(rec("1", { state: "stopped", reason: "agent timed out", costUsd: 3, unknownCostCalls: 1 }), home);
  const lines = outcomeLines("t", targetAt(tmp()), home, NOW, 30);
  expect(lines[1]).toContain("cost unknown for 1 timed-out call");
});

test("per-stage cost and time, and rejections marked wrong; records without stages still count", () => {
  const home = tmp();
  saveTask(rec("1", { merged: true, costUsd: 1, stages: { build: { costUsd: 0.75, seconds: 120 }, seal: { costUsd: 0.25, seconds: 60 } } }), home);
  saveTask(rec("2", { state: "stopped", reason: "x", costUsd: 1, markedWrong: { at: daysAgo(0) }, stages: { build: { costUsd: 1, seconds: 60 } } }), home);
  saveTask(rec("3", { mergeHeld: "y", costUsd: 0 }), home);
  const lines = outcomeLines("t", targetAt(tmp()), home, NOW, 30);
  expect(lines).toContain("marked wrong 1 of 2 rejected (stopped or held)");
  expect(lines).toContain("cost and time per stage (2 of 3 Tasks have it):");
  expect(lines).toContain("  build: $1.75 (88%), 3.0 min");
  expect(lines).toContain("  seal: $0.25 (13%), 1.0 min");
});
