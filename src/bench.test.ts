import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import { benchInit } from "./bench.ts";
import { git } from "./git.ts";
import { saveTask, type TaskRecord } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function setup() {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const parent = git(repo, ["rev-parse", "HEAD"]);
  // A delivered branch: build first, sealed tests last, merged into main with a merge commit.
  git(repo, ["checkout", "-q", "-b", "task"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "build"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "Add sealed acceptance tests"]);
  const head = git(repo, ["rev-parse", "HEAD"]);
  git(repo, ["checkout", "-q", "main"]);
  git(repo, ["merge", "-q", "--no-ff", "-m", "Merge pull request", "task"]);
  const home = tmp();
  const add = (runId: string, over: Partial<TaskRecord> = {}, content: string | null = "test body") => {
    const runDir = join(tmp(), runId);
    if (content !== null) {
      mkdirSync(join(runDir, "sealed"), { recursive: true });
      writeFileSync(join(runDir, "sealed", "a.sealed.test.ts"), content);
    }
    const rec = {
      target: "t", runId, task: { id: runId, title: `T${runId}`, body: "body", source: "text" }, state: "done", branch: "b", worktree: "w", base: "main",
      runDir, costUsd: 0, history: [], merged: true, head, sealed: [{ path: "a.sealed.test.ts", sha256: sha("test body") }], ...over,
    };
    saveTask(rec as TaskRecord, home);
  };
  return { repo, parent, head, home, add, file: join(tmp(), "t.bench.json") };
}

test("writes merged Tasks with sealed tests, using baseSha or where the branch left main", () => {
  const s = setup();
  s.add("1", { baseSha: "f".repeat(40) });
  s.add("2");
  s.add("3", { merged: false });
  const lines = benchInit("t", s.repo, s.file, s.home);
  expect(lines).toEqual(["1 added", "2 added"]);
  const entries = JSON.parse(readFileSync(s.file, "utf8"));
  expect(entries.map((e: { runId: string }) => e.runId)).toEqual(["1", "2"]);
  expect(entries[0].baseSha).toBe("f".repeat(40));
  expect(entries[1].baseSha).toBe(s.parent);
  expect(entries[1].task).toEqual({ id: "2", title: "T2", body: "body", source: "text" });
  expect(entries[1].sealed).toEqual([{ path: "a.sealed.test.ts", sha256: sha("test body"), content: "test body" }]);
});

test("a second run appends only new runIds and leaves existing bytes alone", () => {
  const s = setup();
  s.add("1");
  s.add("2");
  benchInit("t", s.repo, s.file, s.home);
  const before = readFileSync(s.file, "utf8");
  s.add("3");
  expect(benchInit("t", s.repo, s.file, s.home)).toEqual(["1 kept", "2 kept", "3 added"]);
  const after = readFileSync(s.file, "utf8");
  expect(JSON.parse(after)).toHaveLength(3);
  expect(JSON.stringify(JSON.parse(after).slice(0, 2), null, 2).slice(0, -2)).toBe(before.slice(0, -2));
});

test("skips Tasks with a missing or altered sealed file, or no findable base, and still writes the rest", () => {
  const s = setup();
  s.add("1", {}, null);
  s.add("2", {}, "changed");
  s.add("3", { head: undefined });
  s.add("4", { head: "0".repeat(40) });
  s.add("5");
  const lines = benchInit("t", s.repo, s.file, s.home);
  expect(lines[0]).toMatch(/^1 skipped: .*missing/);
  expect(lines[1]).toMatch(/^2 skipped: .*sha256/);
  expect(lines[2]).toMatch(/^3 skipped/);
  expect(lines[3]).toMatch(/^4 skipped/);
  expect(lines[4]).toBe("5 added");
  expect(JSON.parse(readFileSync(s.file, "utf8")).map((e: { runId: string }) => e.runId)).toEqual(["5"]);
  rmSync(s.file);
});
