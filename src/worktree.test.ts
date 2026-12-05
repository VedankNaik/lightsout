import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import { git } from "./git.ts";
import { slugOf } from "./run.ts";
import { addWorktree, baseRef } from "./worktree.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));

test("an empty repo gets an empty first commit on base, and a worktree from it", () => {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  const from = baseRef(repo, "main");
  expect(from).toBe("refs/heads/main");
  expect(git(repo, ["ls-tree", "main"])).toBe("");
  const wt = join(tmp(), "wt");
  addWorktree(repo, wt, "lightsout/1-x", from);
  expect(git(wt, ["branch", "--show-current"])).toBe("lightsout/1-x");
});

test("a clone branches from origin's base, and an existing branch is reused as it is", () => {
  const origin = tmp();
  git(origin, ["init", "-q", "-b", "main"]);
  git(origin, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const repo = join(tmp(), "clone");
  git(tmpdir(), ["clone", "-q", origin, repo]);
  expect(baseRef(repo, "main")).toBe("refs/remotes/origin/main");
  git(repo, ["checkout", "-q", "-b", "lightsout/2-y"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "my unpushed work"]);
  git(repo, ["checkout", "-q", "main"]);
  const mine = git(repo, ["rev-parse", "lightsout/2-y"]);
  const wt = join(tmp(), "wt");
  addWorktree(repo, wt, "lightsout/2-y", "refs/remotes/origin/main");
  expect(git(wt, ["rev-parse", "HEAD"])).toBe(mine);
});

test("a missing base in a repo with history is an error", () => {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  expect(() => baseRef(repo, "dev")).toThrow(/base branch dev not found/);
});

test("slugs are short, lowercase and dash-separated", () => {
  expect(slugOf("Set up the `today` CLI: add, done & list!")).toBe("set-up-the-today-cli-add-done-list");
});
