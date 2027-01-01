import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type AfterMergeResult = { ok: boolean; at: string; detail?: string };

const TIMEOUT_MS = 10 * 60_000;
const TAIL = 600;

/** The merge commit of a merged GitHub PR, or undefined when it cannot be read. */
export function mergeCommitOf(repo: string, url: string): string | undefined {
  const r = spawnSync("gh", ["pr", "view", url, "--json", "mergeCommit", "--jq", ".mergeCommit.oid"], { cwd: repo, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() || undefined : undefined;
}

/** Run the Target's `afterMerge` command once, in the Target's repo, with the merge commit and PR link in its environment. */
export function runAfterMerge(command: string, repo: string, pr: string, commit: string | undefined, env = process.env, timeoutMs = TIMEOUT_MS): AfterMergeResult {
  const at = new Date().toISOString();
  const r = spawnSync(command, { shell: true, cwd: repo, encoding: "utf8", timeout: timeoutMs, windowsHide: true, env: { ...env, LIGHTSOUT_MERGE_COMMIT: commit ?? "", LIGHTSOUT_PR_URL: pr } });
  if (r.status === 0 && !r.error) return { ok: true, at };
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  const why = r.error ? ((r.error as NodeJS.ErrnoException).code === "ETIMEDOUT" ? "timed out" : r.error.message) : `exit ${r.status ?? r.signal}`;
  return { ok: false, at, detail: `${why}${out ? `: ${out.slice(-TAIL)}` : ""}` };
}

const pauseFile = (home: string, target: string) => join(home, "paused", `${target}.json`);

/** Pause pickup for the Target until `lightsout resume-pickup`. */
export function pausePickup(home: string, target: string, reason: string): void {
  mkdirSync(join(home, "paused"), { recursive: true });
  writeFileSync(pauseFile(home, target), JSON.stringify({ reason, at: new Date().toISOString() }));
}

/** Why pickup is paused for the Target, or undefined. */
export function pickupPausedReason(home: string, target: string): string | undefined {
  const f = pauseFile(home, target);
  if (!existsSync(f)) return undefined;
  try {
    return String(JSON.parse(readFileSync(f, "utf8")).reason ?? "paused");
  } catch {
    return "paused (unreadable pause file)";
  }
}

/** Lift the pause. Returns whether there was one. */
export function resumePickup(home: string, target: string): boolean {
  const had = existsSync(pauseFile(home, target));
  rmSync(pauseFile(home, target), { force: true });
  return had;
}
