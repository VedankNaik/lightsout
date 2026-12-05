import { git, gitOk } from "./git.ts";

const hasRef = (repo: string, ref: string) => gitOk(repo, ["rev-parse", "--verify", "-q", ref]);

/** The ref a Task branches from: origin's base, else the local base, else a new empty first commit. */
export function baseRef(repo: string, base: string): string {
  if (gitOk(repo, ["remote", "get-url", "origin"])) git(repo, ["fetch", "-q", "origin"]);
  for (const ref of [`refs/remotes/origin/${base}`, `refs/heads/${base}`]) if (hasRef(repo, ref)) return ref;
  if (hasRef(repo, "HEAD")) throw new Error(`base branch ${base} not found in ${repo}`);
  // An empty repo: commit an empty tree onto base without touching the checkout.
  const tree = git(repo, ["mktree"]);
  const commit = git(repo, ["commit-tree", tree, "-m", "Initial commit"]);
  git(repo, ["update-ref", `refs/heads/${base}`, commit]);
  return `refs/heads/${base}`;
}

/** A worktree on branch; an existing local branch is reused as it is, never reset. */
export function addWorktree(repo: string, path: string, branch: string, from: string): void {
  if (hasRef(repo, `refs/heads/${branch}`)) git(repo, ["worktree", "add", "-q", path, branch]);
  else git(repo, ["worktree", "add", "-q", "--no-track", "-b", branch, path, from]);
}
