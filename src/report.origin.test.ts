// What these tests do NOT cover: the "reverted" wording beyond the exact line, held/stopped/cost lines, revert
// detection for squash merges or reverts of reverts, and the CLI wiring in src/cli.ts. Only a plain `origin` remote
// on the local filesystem is used; no GitHub or gh calls.
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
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
  ({ target: "t", runId: id, task: { id, title: id, body: "", source: "text" }, state: "done", branch: `lightsout/${id}`, worktree: "w", base: "main", runDir: "r", costUsd: 0, history: [{ state: "intake", at: daysAgo(1) }], ...extra }) as TaskRecord;
const targetAt = (path: string) => ({ path, base: "main" }) as unknown as Target;

/** A bare origin, the user's checkout (cloned from it) and a second clone that lightsout/GitHub would push from. */
function setup() {
  const origin = tmp();
  git(origin, ["init", "-q", "--bare", "-b", "main"]);
  const mk = (name: string) => {
    const dir = join(tmp(), name);
    git(tmp(), ["clone", "-q", origin, dir]);
    return dir;
  };
  const gh = mk("gh");
  git(gh, ["checkout", "-q", "-B", "main"]);
  writeFileSync(join(gh, "a.txt"), "a\n");
  git(gh, ["add", "."]);
  git(gh, ["commit", "-q", "-m", "base"]);
  git(gh, ["push", "-q", "origin", "main"]);
  const local = mk("local"); // the user's checkout: pulled once, here
  git(local, ["checkout", "-q", "main"]);
  return { origin, gh, local };
}

/** On gh: branch with one commit, merged --no-ff into main and pushed. Returns the branch head and merge sha. */
function mergeTask(gh: string, branch: string, file: string) {
  git(gh, ["checkout", "-q", "-b", branch, "main"]);
  writeFileSync(join(gh, file), "x\n");
  git(gh, ["add", "."]);
  git(gh, ["commit", "-q", "-m", `work ${file}`]);
  const head = git(gh, ["rev-parse", "HEAD"]).trim();
  git(gh, ["checkout", "-q", "main"]);
  git(gh, ["merge", "-q", "--no-ff", branch, "-m", `Merge pull request from ${branch}`]);
  git(gh, ["push", "-q", "origin", "main"]);
  return { head, merge: git(gh, ["rev-parse", "HEAD"]).trim() };
}

test("a revert that exists only on origin/main is counted (local main is stale)", () => {
  const { gh, local } = setup();
  const a = mergeTask(gh, "lightsout/a", "a1.txt");
  mergeTask(gh, "lightsout/b", "b1.txt");
  git(local, ["pull", "-q", "origin", "main"]); // user pulls here; both merges known locally
  git(gh, ["revert", "-m", "1", "--no-edit", a.merge]);
  git(gh, ["push", "-q", "origin", "main"]);
  expect(git(local, ["log", "main", "--format=%B"])).not.toContain("This reverts commit");

  const home = tmp();
  saveTask(rec("a", { merged: true, head: a.head }), home);
  saveTask(rec("b", { merged: true, head: git(gh, ["rev-parse", "HEAD~1^2"]).trim() }), home);
  const lines = outcomeLines("t", targetAt(local), home, NOW, 30);
  expect(lines).toContain("reverted 1 of 2 merged (50%)");
});

test("a Task whose merge landed only on origin/main is merged, and its revert counts", () => {
  const { gh, local } = setup();
  const a = mergeTask(gh, "lightsout/a", "a1.txt");
  git(gh, ["revert", "-m", "1", "--no-edit", a.merge]);
  git(gh, ["push", "-q", "origin", "main"]);
  // local main was never pulled: it has neither the merge nor the revert.
  const home = tmp();
  saveTask(rec("a", { head: a.head, state: "ship" }), home); // not marked merged: found via its landing commit
  const lines = outcomeLines("t", targetAt(local), home, NOW, 30);
  expect(lines[0]).toBe("Tasks 1: merged 1, held 0, stopped 0, other 0");
  expect(lines).toContain("reverted 1 of 1 merged (100%)");
});

test("control: no revert anywhere gives 0%, with a stale local main and a fresh origin", () => {
  const { gh, local } = setup();
  const a = mergeTask(gh, "lightsout/a", "a1.txt");
  const home = tmp();
  saveTask(rec("a", { merged: true, head: a.head }), home);
  expect(outcomeLines("t", targetAt(local), home, NOW, 30)).toContain("reverted 0 of 1 merged (0%)");
});

test("control: a repo with no origin still reads the local base", () => {
  const r = tmp();
  git(r, ["init", "-q", "-b", "main"]);
  git(r, ["commit", "-q", "--allow-empty", "-m", "base"]);
  git(r, ["checkout", "-q", "-b", "task"]);
  writeFileSync(join(r, "a.txt"), "x");
  git(r, ["add", "."]);
  git(r, ["commit", "-q", "-m", "work"]);
  const head = git(r, ["rev-parse", "HEAD"]).trim();
  git(r, ["checkout", "-q", "main"]);
  git(r, ["merge", "-q", "--no-ff", "task", "-m", "merge task"]);
  git(r, ["revert", "-m", "1", "--no-edit", "HEAD"]);
  const home = tmp();
  saveTask(rec("a", { merged: true, head }), home);
  expect(outcomeLines("t", targetAt(r), home, NOW, 30)).toContain("reverted 1 of 1 merged (100%)");
});

test("report does not create a commit or branch in an empty repository", () => {
  const r = tmp();
  git(r, ["init", "-q", "-b", "main"]);
  const home = tmp();
  saveTask(rec("a", { merged: true }), home);
  const lines = outcomeLines("t", targetAt(r), home, NOW, 30);
  expect(lines).toContain("reverted 0 of 1 merged (0%)");
  expect(existsSync(join(r, ".git", "refs", "heads", "main"))).toBe(false);
  expect(() => git(r, ["rev-parse", "--verify", "-q", "refs/heads/main"])).toThrow();
});
