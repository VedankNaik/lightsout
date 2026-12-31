import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { git, gitEnv } from "./git.ts";

/** The branch that holds published images. Never the Task branch (ADR 0019). */
export const EVIDENCE_BRANCH = "lightsout-evidence";
const PNG = "89504e470d0a1a0a";
const MAX_BYTES = 3_500_000;

/** The newest `review-*` folder of a Run: where the private check was told to write evidence. */
export function evidenceDir(runDir: string): string | undefined {
  if (!existsSync(runDir)) return undefined;
  const dirs = readdirSync(runDir).filter((n) => n.startsWith("review-")).map((n) => join(runDir, n)).filter((p) => statSync(p).isDirectory());
  return dirs.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

/** `https://github.com/o/r` from a GitHub remote URL; undefined for any other host. */
export function githubWebUrl(remote: string): string | undefined {
  const m = /^(?:https:\/\/(?:[^@/]+@)?|git@|ssh:\/\/git@)github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i.exec(remote.trim());
  return m ? `https://github.com/${m[1]}` : undefined;
}

/** The PR section that shows the images. */
export function screenshotSection(web: string | undefined, folder: string, names: string[]): string {
  const path = (n: string) => `${folder}/${n}`;
  // Without a GitHub address the image refers to its path on the evidence branch (no remote URL, so no credentials).
  const url = (n: string) => web ? `${web}/blob/${EVIDENCE_BRANCH}/${path(n)}?raw=true` : `${EVIDENCE_BRANCH}/${path(n)}`;
  const rows = names.map((n) => `### ${n.replace(/\.png$/, "")}\n\n![${n}](${url(n)})`);
  return `## Screenshots\n\nStored on the \`${EVIDENCE_BRANCH}\` branch, not on this branch.\n\n${rows.join("\n\n")}\n\n`;
}

/**
 * Commit the named PNGs from `dir` to `<folder>/` on the evidence branch and push it, without touching any worktree or the Task branch.
 * Returns the PR section. Throws when a file is missing or not a PNG, or the push fails.
 */
export function publishScreenshots(o: { repo: string; dir: string; names: string[]; folder: string }): string {
  // Only a GitHub address is ever put in the PR; any other origin may carry credentials or have no web layout.
  const web = githubWebUrl(git(o.repo, ["remote", "get-url", "origin"]));
  const files = o.names.map((name) => {
    const file = join(o.dir, name);
    if (!existsSync(file)) throw new Error(`screenshot not written by the private check: ${name}`);
    const st = lstatSync(file);
    if (!st.isFile() || st.size === 0 || st.size > MAX_BYTES) throw new Error(`invalid screenshot: ${name}`);
    const data = readFileSync(file);
    if (data.subarray(0, 8).toString("hex") !== PNG) throw new Error(`screenshot is not a PNG: ${name}`);
    return { name, data };
  });
  const tmp = mkdtempSync(join(tmpdir(), "lightsout-evidence-"));
  try {
    const env = { ...gitEnv, GIT_INDEX_FILE: join(tmp, "index") };
    const run = (args: string[], input?: Buffer | string) => String(execFileSync("git", args, { cwd: o.repo, env, input, encoding: "utf8", stdio: "pipe" })).trim();
    let parent: string | undefined;
    try {
      git(o.repo, ["fetch", "-q", "origin", `+refs/heads/${EVIDENCE_BRANCH}:refs/lightsout/evidence`]);
      parent = git(o.repo, ["rev-parse", "refs/lightsout/evidence"]);
      run(["read-tree", parent]);
    } catch { parent = undefined; }
    for (const f of files) {
      const blob = String(execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: o.repo, env, input: f.data, encoding: "utf8", stdio: "pipe" })).trim();
      run(["update-index", "--add", "--cacheinfo", `100644,${blob},${o.folder}/${f.name}`]);
    }
    const tree = run(["write-tree"]);
    const commit = git(o.repo, ["-c", "user.name=lightsout", "-c", "user.email=lightsout@users.noreply.github.com", "commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", `Screenshots for ${o.folder}`]);
    git(o.repo, ["push", "-q", "origin", `${commit}:refs/heads/${EVIDENCE_BRANCH}`]);
    return screenshotSection(web, o.folder, o.names);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
