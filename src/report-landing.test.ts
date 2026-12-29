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
const rec = (id: string, extra: Partial<TaskRecord>): TaskRecord =>
  ({ target: "t", runId: id, task: { id, title: id, body: "", source: "text" }, state: "done", branch: "b", worktree: "w", base: "main", runDir: "r", costUsd: 1, history: [{ state: "intake", at: new Date(NOW - 86_400_000).toISOString() }], ...extra }) as TaskRecord;

function branchWork(repo: string, name: string): string {
  git(repo, ["checkout", "-q", "-b", name, "main"]);
  writeFileSync(join(repo, `${name.replace(/\//g, "-")}.txt`), "x");
  git(repo, ["add", "."]);
  git(repo, ["commit", "-q", "-m", `work ${name}`]);
  const head = git(repo, ["rev-parse", "HEAD"]);
  git(repo, ["checkout", "-q", "main"]);
  return head;
}

test("landing by merge head, by branch subject, and not at all; revert via branch merge", () => {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "base"]);
  const h1 = branchWork(repo, "one");
  git(repo, ["merge", "-q", "--no-ff", "one", "-m", "merge one"]);
  branchWork(repo, "lightsout/abc");
  git(repo, ["merge", "-q", "--no-ff", "lightsout/abc", "-m", "Merge pull request #5 from someone/lightsout/abc"]);
  const merge = git(repo, ["rev-parse", "HEAD"]);
  const h3 = branchWork(repo, "never");
  const home = tmp();
  const target = { path: repo, base: "main" } as unknown as Target;
  saveTask(rec("1", { head: h1, branch: "one", costUsd: 2 }), home);
  saveTask(rec("2", { branch: "lightsout/abc", costUsd: 4 }), home);
  saveTask(rec("3", { head: h3, branch: "never", costUsd: 3 }), home);
  let lines = outcomeLines("t", target, home, NOW, 30);
  expect(lines[0]).toBe("Tasks 3: merged 2, held 0, stopped 0, other 1");
  expect(lines[1]).toContain("$3.00 per merged Task");
  expect(lines[2]).toBe("reverted 0 of 2 merged (0%)");
  git(repo, ["revert", "-m", "1", "--no-edit", merge]);
  lines = outcomeLines("t", target, home, NOW, 30);
  expect(lines[2]).toBe("reverted 1 of 2 merged (50%)");
});
