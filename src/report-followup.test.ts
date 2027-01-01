// Acceptance tests for "report: count follow-up fixes, not only reverts".
// Follow-up fix = commit on the base whose subject starts `fix:` or `fix(`, within 14 days of the Task landing,
// that changes lines the Task added. The output format is not fixed by the Task, so these tests only check that
// the commit's short SHA is (or is not) present in the report output.
// Not covered: the exact wording or layout of the lines, the count shown, renames/moved lines, fixes that land
// before the Task, several Tasks sharing one file, and the 14-day boundary to the hour.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { Target } from "./config.ts";
import { outcomeLines } from "./report.ts";
import { saveTask, type TaskRecord } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const NOW = Date.parse("2027-01-31T12:00:00Z");
const rec = (id: string, extra: Partial<TaskRecord>): TaskRecord =>
  ({ target: "t", runId: id, task: { id, title: id, body: "", source: "text" }, state: "done", branch: "b", worktree: "w", base: "main", runDir: "r", costUsd: 1, history: [{ state: "intake", at: "2027-01-10T09:00:00Z" }], ...extra }) as TaskRecord;

let when = "2027-01-01T10:00:00Z";
const at = (iso: string) => { when = iso; };
// Own helper: ./git.ts copies process.env once at load, so it would ignore the commit dates set here.
const git = (cwd: string, args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } }).trim();
const short = (repo: string) => git(repo, ["rev-parse", "--short=7", "HEAD"]);

const BASE = ["alpha = 1", "beta = 2", "gamma = 3", "delta = 4"];

/** A repo whose main holds shared.txt, plus a Task branch that appends two lines and is merged on 2027-01-11. */
function setup() {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  at("2027-01-01T10:00:00Z");
  writeFileSync(join(repo, "shared.txt"), BASE.join("\n") + "\n");
  git(repo, ["add", "."]);
  git(repo, ["commit", "-q", "-m", "base"]);
  git(repo, ["checkout", "-q", "-b", "task"]);
  at("2027-01-10T12:00:00Z");
  writeFileSync(join(repo, "shared.txt"), [...BASE, "task_one = 10", "task_two = 20"].join("\n") + "\n");
  git(repo, ["commit", "-q", "-am", "add task lines"]);
  const head = git(repo, ["rev-parse", "HEAD"]);
  git(repo, ["checkout", "-q", "main"]);
  at("2027-01-11T10:00:00Z");
  git(repo, ["merge", "-q", "--no-ff", "task", "-m", "Merge task"]);
  const home = tmp();
  saveTask(rec("1", { head, branch: "task" }), home);
  const target = { path: repo, base: "main" } as unknown as Target;
  return { repo, home, target };
}

function edit(repo: string, from: string, to: string, when: string, message: string): string {
  at(when);
  const p = join(repo, "shared.txt");
  writeFileSync(p, readFileSync(p, "utf8").replace(from, to));
  git(repo, ["commit", "-q", "-am", message]);
  return short(repo);
}

const report = (s: ReturnType<typeof setup>) => outcomeLines("t", s.target, s.home, NOW, 30).join("\n");

test("a fix: commit within 14 days that changes a line the Task added is listed", () => {
  const s = setup();
  const sha = edit(s.repo, "task_two = 20", "task_two = 21", "2027-01-14T10:00:00Z", "fix: task_two was off by one");
  expect(report(s)).toContain(sha);
});

test("a fix(scope): commit within 14 days is listed too, and the fix subject is shown for a person to check", () => {
  const s = setup();
  const sha = edit(s.repo, "task_one = 10", "task_one = 11", "2027-01-20T10:00:00Z", "fix(parser): task_one wrong");
  const out = report(s);
  expect(out).toContain(sha);
  expect(out).toContain("task_one wrong");
});

test("an unrelated fix to the same file (only lines the Task did not add) is not listed", () => {
  const s = setup();
  const sha = edit(s.repo, "beta = 2", "beta = 22", "2027-01-14T10:00:00Z", "fix: beta was wrong");
  expect(report(s)).not.toContain(sha);
});

test("a non-fix change to the Task's lines is not listed", () => {
  const s = setup();
  const sha = edit(s.repo, "task_two = 20", "task_two = 25", "2027-01-14T10:00:00Z", "feat: raise task_two");
  const sha2 = edit(s.repo, "task_one = 10", "task_one = 12", "2027-01-15T10:00:00Z", "refactor: tidy task_one");
  const out = report(s);
  expect(out).not.toContain(sha);
  expect(out).not.toContain(sha2);
});

test("a fix to the Task's lines made more than 14 days after landing is not listed", () => {
  const s = setup();
  // landed 2027-01-11; 2027-01-30 is 19 days later
  const sha = edit(s.repo, "task_two = 20", "task_two = 30", "2027-01-30T10:00:00Z", "fix: much later");
  expect(report(s)).not.toContain(sha);
});

test("worst case: only the right one of several commits is listed", () => {
  const s = setup();
  const unrelated = edit(s.repo, "gamma = 3", "gamma = 33", "2027-01-12T10:00:00Z", "fix: gamma");
  const real = edit(s.repo, "task_one = 10", "task_one = 15", "2027-01-13T10:00:00Z", "fix: task_one");
  const late = edit(s.repo, "task_two = 20", "task_two = 40", "2027-01-31T08:00:00Z", "fix: way too late");
  const out = report(s);
  expect(out).toContain(real);
  expect(out).not.toContain(unrelated);
  expect(out).not.toContain(late);
});

test("control: with no later commits the existing lines are unchanged and nothing follow-up is listed", () => {
  const s = setup();
  const lines = outcomeLines("t", s.target, s.home, NOW, 30);
  expect(lines[0]).toBe("Tasks 1: merged 1, held 0, stopped 0, other 0");
  expect(lines[2]).toBe("reverted 0 of 1 merged (0%)");
  expect(lines.join("\n")).not.toMatch(/[0-9a-f]{7}/);
});
