import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, gitOk } from "./git.ts";

export const msg = (e: unknown): string => {
  const { stderr, message } = e as { stderr?: string; message: string };
  return (stderr || message).trim();
};

/** Fetch origin so the base ref is current. Returns "" (also with no origin, where the local base is the base) or the error. Writes nothing to .git/config. */
export function fetchBase(cwd: string): string {
  if (!gitOk(cwd, ["remote", "get-url", "origin"])) return "";
  try {
    git(cwd, ["fetch", "-q", "origin"]);
    return "";
  } catch (e) {
    return msg(e);
  }
}

export const refSha = (cwd: string, ref: string): string => git(cwd, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]);

const contains = (cwd: string, sha: string) => gitOk(cwd, ["merge-base", "--is-ancestor", sha, "HEAD"]);
const mergeInProgress = (cwd: string) => existsSync(resolve(cwd, git(cwd, ["rev-parse", "--git-path", "MERGE_HEAD"])));
const unmerged = (cwd: string): string[] => git(cwd, ["diff", "--name-only", "-z", "--diff-filter=U"]).split("\0").filter(Boolean);
const hasMarkers = (cwd: string, file: string) => {
  try {
    return /^(<{7}|>{7})( |$)/m.test(readFileSync(join(cwd, file), "utf8"));
  } catch {
    return false;
  }
};

export type MergeResult = { kind: "uptodate" } | { kind: "merged"; commits: number } | { kind: "conflict"; files: string[] } | { kind: "error"; error: string };

/** Merge the base commit into the worktree's branch (never a rebase). Anything uncommitted must be committed first. */
export function mergeBase(cwd: string, sha: string, baseName: string): MergeResult {
  if (contains(cwd, sha)) return { kind: "uptodate" };
  const commits = Number(git(cwd, ["rev-list", "--count", `HEAD..${sha}`]));
  try {
    git(cwd, ["merge", "--no-edit", "-q", "-m", `Merge ${baseName} into the Task branch`, sha]);
    return { kind: "merged", commits };
  } catch (e) {
    const files = unmerged(cwd);
    if (files.length) return { kind: "conflict", files };
    if (mergeInProgress(cwd)) gitOk(cwd, ["merge", "--abort"]);
    return { kind: "error", error: msg(e) };
  }
}

/** After a repair round: complete the merge if the agent left it staged. Returns the files still unresolved, or [] when the base is merged. */
export function unresolvedAfterRepair(cwd: string, sha: string, files: string[]): string[] {
  const left = new Set([...unmerged(cwd), ...files.filter((f) => hasMarkers(cwd, f))]);
  if (left.size) return [...left];
  if (mergeInProgress(cwd)) {
    git(cwd, ["add", "-A"]);
    git(cwd, ["commit", "-q", "--no-edit"]);
  }
  return contains(cwd, sha) ? [] : files;
}
