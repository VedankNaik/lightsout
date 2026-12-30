import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { Target } from "./config.ts";
import { git, gitOk } from "./git.ts";
import { outcomeLines } from "./report.ts";
import { saveTask, type TaskRecord } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const NOW = Date.parse("2026-12-15T12:00:00Z");

test("a revert only on origin/main is counted; an empty repo gets no commit", () => {
  const origin = tmp();
  git(origin, ["init", "-q", "-b", "main"]);
  git(origin, ["commit", "-q", "--allow-empty", "-m", "base"]);
  const clone = join(tmp(), "c");
  git(tmp(), ["clone", "-q", origin, clone]);
  writeFileSync(join(origin, "f.txt"), "x");
  git(origin, ["add", "."]);
  git(origin, ["commit", "-q", "-m", "work"]);
  const head = git(origin, ["rev-parse", "HEAD"]);
  git(origin, ["revert", "--no-edit", "HEAD"]);
  const home = tmp();
  saveTask({ target: "t", runId: "a", task: { id: "a", title: "a", body: "", source: "text" }, state: "done", branch: "b", worktree: "w", base: "main", runDir: "r", costUsd: 1, merged: true, head, history: [{ state: "intake", at: new Date(NOW - 86_400_000).toISOString() }] } as TaskRecord, home);
  const lines = outcomeLines("t", { path: clone, base: "main" } as unknown as Target, home, NOW);
  expect(lines.join("\n")).toContain("reverted 1 of 1");

  const empty = tmp();
  git(empty, ["init", "-q", "-b", "main"]);
  outcomeLines("t", { path: empty, base: "main" } as unknown as Target, home, NOW);
  expect(gitOk(empty, ["rev-parse", "--verify", "-q", "refs/heads/main"])).toBe(false);
});
