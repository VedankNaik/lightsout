// What these tests do NOT cover: the `report` CLI wiring, the exact "other"/"stopped" wording, reading the base's
// git log once per report (performance), a base ref other than local `main` (#127), a record that has a `head`
// that never landed but whose branch matches a merge subject, and squash merges (no landing commit to find).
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
const rec = (id: string, extra: Partial<TaskRecord>): TaskRecord =>
  ({ target: "t", runId: id, task: { id, title: id, body: "", source: "text" }, state: "done", branch: `b-${id}`, worktree: "w", base: "main", runDir: "r", costUsd: 0, history: [{ state: "intake", at: daysAgo(1) }], ...extra }) as TaskRecord;
const targetAt = (path: string) => ({ path, base: "main" }) as unknown as Target;

function newRepo(): string {
  const r = tmp();
  git(r, ["init", "-q", "-b", "main"]);
  git(r, ["commit", "-q", "--allow-empty", "-m", "base"]);
  return r;
}

/** Commit a file on a new branch off main, return its SHA, and go back to main. */
function branchWith(repo: string, branch: string, file: string): string {
  git(repo, ["checkout", "-q", "-b", branch, "main"]);
  writeFileSync(join(repo, file), file);
  git(repo, ["add", file]);
  git(repo, ["commit", "-q", "-m", `work ${file}`]);
  const sha = git(repo, ["rev-parse", "HEAD"]);
  git(repo, ["checkout", "-q", "main"]);
  return sha;
}

test("a Task with merged unset whose head was merged by a person counts as merged; an unlanded head and a lightsout-merged Task are the controls", () => {
  const repo = newRepo();
  const landed = branchWith(repo, "task-a", "a.txt");
  const never = branchWith(repo, "task-c", "c.txt");
  git(repo, ["merge", "-q", "--no-ff", "task-a", "-m", "Merge pull request #1 from someone/task-a"]);
  const home = tmp();
  saveTask(rec("a", { head: landed, costUsd: 2 }), home);
  saveTask(rec("c", { head: never, costUsd: 3 }), home);
  saveTask(rec("x", { merged: true, head: "0".repeat(40), costUsd: 1 }), home);
  const lines = outcomeLines("t", targetAt(repo), home, NOW);
  expect(lines[0]).toBe("Tasks 3: merged 2, held 0, stopped 0, other 1");
  expect(lines[1]).toBe("cost $6.00 total, $1.50 per merged Task, $3.00 on Tasks that didn't merge");
  expect(lines).toContain("reverted 0 of 2 merged (0%)");
});

test("a Task with no head is found by the merge-commit subject, and counts as reverted after git revert of that merge", () => {
  const repo = newRepo();
  branchWith(repo, "lightsout/abc", "abc.txt");
  branchWith(repo, "lightsout/bc", "bc.txt");
  git(repo, ["merge", "-q", "--no-ff", "lightsout/abc", "-m", "Merge pull request #5 from someone/lightsout/abc"]);
  const mergeSha = git(repo, ["rev-parse", "HEAD"]);
  const home = tmp();
  saveTask(rec("abc", { branch: "lightsout/abc", costUsd: 4 }), home);
  // "lightsout/bc" is a suffix of the text of the subject but not of its path: it must not match.
  saveTask(rec("bc", { branch: "lightsout/bc", costUsd: 1 }), home);
  const before = outcomeLines("t", targetAt(repo), home, NOW);
  expect(before[0]).toBe("Tasks 2: merged 1, held 0, stopped 0, other 1");
  expect(before[1]).toBe("cost $5.00 total, $4.00 per merged Task, $1.00 on Tasks that didn't merge");
  expect(before).toContain("reverted 0 of 1 merged (0%)");
  git(repo, ["revert", "-m", "1", "--no-edit", mergeSha]);
  const after = outcomeLines("t", targetAt(repo), home, NOW);
  expect(after).toContain("reverted 1 of 1 merged (100%)");
});

test("a fast-forwarded head counts as merged and a revert of it counts", () => {
  const repo = newRepo();
  const head = branchWith(repo, "ff", "ff.txt");
  git(repo, ["merge", "-q", "--ff-only", "ff"]);
  const home = tmp();
  saveTask(rec("ff", { head, costUsd: 2 }), home);
  const lines = outcomeLines("t", targetAt(repo), home, NOW);
  expect(lines[0]).toBe("Tasks 1: merged 1, held 0, stopped 0, other 0");
  expect(lines[1]).toBe("cost $2.00 total, $2.00 per merged Task, $0.00 on Tasks that didn't merge");
  git(repo, ["revert", "--no-edit", head]);
  expect(outcomeLines("t", targetAt(repo), home, NOW)).toContain("reverted 1 of 1 merged (100%)");
});

test("a held Task that a person later merged counts as merged and still appears on the held line", () => {
  const repo = newRepo();
  const head = branchWith(repo, "held", "h.txt");
  git(repo, ["merge", "-q", "--no-ff", "held", "-m", "Merge pull request #2 from someone/held"]);
  const home = tmp();
  saveTask(rec("held", { head, mergeHeld: "touches src/gate.ts", costUsd: 2 }), home);
  const lines = outcomeLines("t", targetAt(repo), home, NOW);
  expect(lines[1]).toContain("$2.00 per merged Task");
  expect(lines).toContain("reverted 0 of 1 merged (0%)");
  expect(lines.some((l) => l.startsWith("held 1: touches src/gate.ts"))).toBe(true);
});
