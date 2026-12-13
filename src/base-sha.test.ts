import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { start, type Deps } from "./run.ts";
import { loadTaskRecord, saveTask } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));

test("start saves the full base commit id, and it stays when the base moves", () => {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const x = git(repo, ["rev-parse", "HEAD"]);
  const home = tmp();
  const deps = { load: (intake: string, ref: string, cwd: string) => loadTask(intake as never, ref, cwd), post: () => "1", comments: () => [] } as unknown as Deps;
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], hold: [] } as unknown as Target;
  const rec = start("t", target, "Add a thing", home, deps);
  expect(rec.baseSha).toMatch(/^[0-9a-f]{40}$/);
  expect(rec.baseSha).toBe(x);

  git(repo, ["commit", "-q", "--allow-empty", "-m", "two"]);
  expect(git(repo, ["rev-parse", "main"])).not.toBe(x);
  expect(loadTaskRecord("t", rec.runId, home).baseSha).toBe(x);
});

test("a record saved without baseSha still loads", () => {
  const home = tmp();
  const rec = { target: "t", runId: "1", task: { id: "1", title: "x", body: "", source: "text" }, state: "done", branch: "b", worktree: "w", base: "refs/remotes/origin/main", runDir: "r", costUsd: 0, history: [] };
  saveTask(rec as never, home);
  expect(loadTaskRecord("t", "1", home).baseSha).toBeUndefined();
});
