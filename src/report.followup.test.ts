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
const NOW = Date.now();
const rec = (id: string, extra: Partial<TaskRecord>): TaskRecord =>
  ({ target: "t", runId: id, task: { id, title: id, body: "", source: "text" }, state: "done", branch: `b-${id}`, worktree: "w", base: "main", runDir: "r", costUsd: 0, history: [{ state: "intake", at: new Date(NOW - 86_400_000).toISOString() }], ...extra }) as TaskRecord;

function setup(): { repo: string; head: string } {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  writeFileSync(join(repo, "f.txt"), "old1\nold2\nold3\n");
  git(repo, ["add", "."]);
  git(repo, ["commit", "-q", "-m", "base"]);
  git(repo, ["checkout", "-q", "-b", "task", "main"]);
  writeFileSync(join(repo, "f.txt"), "old1\nold2\nold3\nnew1\nnew2\n");
  git(repo, ["commit", "-q", "-am", "task work"]);
  const head = git(repo, ["rev-parse", "HEAD"]);
  git(repo, ["checkout", "-q", "main"]);
  git(repo, ["merge", "-q", "--no-ff", "task", "-m", "Merge pull request #1 from x/task"]);
  return { repo, head };
}
const run = (repo: string, head: string) => {
  const home = tmp();
  saveTask(rec("a", { head }), home);
  return outcomeLines("t", { path: repo, base: "main" } as unknown as Target, home, NOW + 60_000);
};

test("a fix: commit changing lines the Task added is listed under the Task", () => {
  const { repo, head } = setup();
  writeFileSync(join(repo, "f.txt"), "old1\nold2\nold3\nnew1\nfixed\n");
  git(repo, ["commit", "-q", "-am", "fix: second line"]);
  const lines = run(repo, head);
  expect(lines.some((l) => l.startsWith("follow-up fixes 1 of 1 merged"))).toBe(true);
  expect(lines.some((l) => /^ {2}a: [0-9a-f]{8} fix: second line$/.test(l))).toBe(true);
});

test("a fix: commit on other lines of the same file, or a non-fix commit on the Task's lines, is not listed", () => {
  const { repo, head } = setup();
  writeFileSync(join(repo, "f.txt"), "old1\nchanged\nold3\nnew1\nnew2\n");
  git(repo, ["commit", "-q", "-am", "fix(core): unrelated line"]);
  writeFileSync(join(repo, "f.txt"), "old1\nchanged\nold3\nnew1\nrewritten\n");
  git(repo, ["commit", "-q", "-am", "feat: reworks it"]);
  const lines = run(repo, head);
  expect(lines.some((l) => l.startsWith("follow-up fixes 0 of 1 merged"))).toBe(true);
  expect(lines.some((l) => l.startsWith("  a:"))).toBe(false);
});
