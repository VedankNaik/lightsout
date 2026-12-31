import { execFileSync } from "node:child_process";
import { git } from "./git.ts";
import { az, withTempFile } from "./intake.ts";
import type { AgentResult } from "./result.ts";

const GATE_TAIL = 30_000;
const cell =(s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export function prBody(summary: string, assumptions: AgentResult["assumptions"], gateOutput: string, sealed?: { files: string[]; result: string }, notes = ""): string {
  const rows = assumptions.map((a) => `| ${cell(a.point)} | ${cell(a.assumed)} | ${cell(a.why)} | ${a.risk} |`);
  const table = rows.length ? ["| Point | Assumed | Why | Risk |", "| --- | --- | --- | --- |", ...rows].join("\n") : "None.";
  // GitHub refuses a PR body over 65,536 characters; keep the tail, where failures and the summary line are.
  const out = gateOutput.trim();
  gateOutput = out.length > GATE_TAIL ? `[first ${out.length - GATE_TAIL} characters cut; the full log is gate.log in the Run folder]\n…${out.slice(-GATE_TAIL)}` : out;
  // A longer fence than any in the output keeps the block closed.
  const fence = "`".repeat(Math.max(3, ...(gateOutput.match(/`+/g) ?? []).map((m) => m.length + 1)));
  const sealedSection = sealed ? `## Sealed tests\n\n${sealed.files.map((f) => `- \`${f}\``).join("\n")}\n\nResult: ${sealed.result}\n\n` : "";
  return `${summary}\n\n## Assumptions\n\n${table}\n\n${sealedSection}${notes}<details>\n<summary>Gate output</summary>\n\n${fence}\n${gateOutput.trim()}\n${fence}\n\n</details>\n`;
}

/** Azure Repos remotes live on dev.azure.com or *.visualstudio.com; anything else is treated as GitHub. */
export const isAzureRemote = (url: string): boolean => /(^|[@/.])(dev\.azure\.com|[^/@]+\.visualstudio\.com)[:/]/i.test(url);

/** The PR web URL from the JSON of `az repos pr create`. */
export const azurePrUrl = (json: string): string => {
  const pr = JSON.parse(json) as { pullRequestId: number; repository: { webUrl: string } };
  return `${pr.repository.webUrl}/pullrequest/${pr.pullRequestId}`;
};

/** The `gh` calls that ready and merge a PR; the merge is refused if the branch no longer holds `sha`. */
export const mergeArgs = (url: string, sha: string): string[][] => [["pr", "ready", url], ["pr", "merge", url, "--merge", "--delete-branch", "--match-head-commit", sha]];

/** Mark a draft GitHub PR ready (a no-op when it already is). Throws on failure. */
export function readyPr(repo: string, url: string): void {
  execFileSync("gh", mergeArgs(url, "")[0], { cwd: repo, encoding: "utf8", stdio: "pipe" });
}

/** Merge a ready GitHub PR (only at commit `sha`), deleting the branch. Throws on failure. */
export function mergePr(repo: string, url: string, sha: string): void {
  execFileSync("gh", mergeArgs(url, sha)[1], { cwd: repo, encoding: "utf8", stdio: "pipe" });
}

/** What a PR's checks say: `none` = none reported (CI may not have started), `unknown` = this host's checks can't be read. */
export type ChecksState = { state: "pass" | "fail" | "pending" | "none" | "unknown"; detail?: string };

const BUCKETS: Record<string, string> = { pass: "pass", success: "pass", skipping: "skipping", skipped: "skipping", neutral: "skipping", fail: "fail", failure: "fail", error: "fail", cancel: "cancel", cancelled: "cancel", timed_out: "fail", pending: "pending", queued: "pending", in_progress: "pending", waiting: "pending", expected: "pending" };

/** Fold the check buckets of `gh pr checks --json name,bucket` into one state. */
export function classifyChecks(checks: { name?: string; bucket?: string; state?: string }[]): ChecksState {
  if (!checks.length) return { state: "none" };
  const b = (c: { bucket?: string; state?: string }) => BUCKETS[String(c.bucket ?? c.state ?? "").toLowerCase()] ?? "?";
  const bad = checks.filter((c) => b(c) === "fail" || b(c) === "cancel");
  if (bad.length) return { state: "fail", detail: bad.map((c) => c.name ?? "?").join(", ") };
  const wait = checks.filter((c) => b(c) === "pending");
  if (wait.length) return { state: "pending", detail: wait.map((c) => c.name ?? "?").join(", ") };
  if (checks.every((c) => b(c) === "pass" || b(c) === "skipping")) return { state: "pass" };
  return { state: "unknown", detail: `unrecognised check result: ${checks.map((c) => c.bucket ?? c.state).join(", ")}` };
}

/** Parse `gh pr checks` output: JSON, or the tab-separated table (name, result, ...). Undefined when neither. */
function parseChecks(out: string): { name?: string; bucket?: string; state?: string }[] | undefined {
  const t = out.trim();
  if (!t) return [];
  if (t.startsWith("[")) {
    try {
      return JSON.parse(t);
    } catch {
      return undefined;
    }
  }
  const rows = t.split(/\r?\n/).map((l) => l.split("\t"));
  return rows.every((r) => r.length >= 2 && BUCKETS[r[1].trim().toLowerCase()]) ? rows.map((r) => ({ name: r[0], bucket: r[1].trim() })) : undefined;
}

/** The PR's check results. Only GitHub is read; any other host, or a read that fails, is `unknown` so it never auto-merges. */
export function prChecks(repo: string, url: string): ChecksState {
  if (isAzureRemote(url)) return { state: "unknown", detail: "checks of this code host cannot be read" };
  let out: string;
  let stderr = "";
  try {
    out = String(execFileSync("gh", ["pr", "checks", url, "--json", "name,bucket,state"], { cwd: repo, encoding: "utf8", stdio: "pipe" }) ?? "");
  } catch (e) {
    // `gh pr checks` exits non-zero for failing (1) and pending (8) checks but still prints its result.
    const err = e as { stdout?: string; stderr?: string };
    out = String(err.stdout ?? "");
    stderr = String(err.stderr ?? "");
    if (/no checks reported/i.test(stderr + out)) return { state: "none" };
    if (!out.trim()) return { state: "unknown", detail: (stderr || (e as Error).message || "could not read the checks").trim().slice(0, 200) };
  }
  const parsed = parseChecks(out);
  if (!parsed) return { state: "unknown", detail: (stderr || out).trim().slice(0, 200) || "could not read the checks" };
  return classifyChecks(parsed);
}

/** The state of a GitHub PR (`OPEN`, `MERGED`, `CLOSED`); undefined for another host or when it cannot be read. */
export function prState(repo: string, url: string): string | undefined {
  if (isAzureRemote(url)) return undefined;
  try {
    return String(execFileSync("gh", ["pr", "view", url, "--json", "state", "--jq", ".state"], { cwd: repo, encoding: "utf8", stdio: "pipe" })).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** The PR already made for `branch`: an open one, else a merged one (an earlier attempt got that far). Undefined when there is none or the lookup fails. */
export function existingPr(repo: string, branch: string, azure: boolean): string | undefined {
  try {
    if (azure) {
      const list = JSON.parse(az(["repos", "pr", "list", "--source-branch", branch, "--status", "active", "--output", "json"], repo)) as unknown[];
      return list.length ? azurePrUrl(JSON.stringify(list[0])) : undefined;
    }
    const out = execFileSync("gh", ["pr", "list", "--head", branch, "--state", "all", "--json", "url,state", "--limit", "20"], { cwd: repo, encoding: "utf8", stdio: "pipe" });
    const prs = JSON.parse(out) as { url: string; state: string }[];
    return (prs.find((p) => p.state === "OPEN") ?? prs.find((p) => p.state === "MERGED"))?.url;
  } catch {
    return undefined;
  }
}

/** Push the branch (`branch`, `pr`) and open a draft PR (`pr`). Returns the PR URL, if any; throws on failure. */
export function deliver(opts: { delivery: "branch" | "pr"; repo: string; worktree: string; branch: string; base: string; task: string; body: string; workItem?: string }): string | undefined {
  // The branch is this Run's own; a retry may have rewritten what an earlier attempt pushed. The lease still refuses someone else's push.
  git(opts.worktree, ["push", "--force-with-lease", "origin", opts.branch]);
  if (opts.delivery !== "pr") return undefined;
  // GitHub rejects titles over 256 characters.
  const title = opts.task.split(/\r?\n/)[0].trim().slice(0, 256);
  const azure = isAzureRemote(git(opts.worktree, ["remote", "get-url", "origin"]));
  const existing = existingPr(opts.repo, opts.branch, azure);
  if (existing) return existing;
  return withTempFile(opts.body, (file) => {
    if (!azure) {
      const args = ["pr", "create", "--draft", "--base", opts.base, "--head", opts.branch, "--title", title, "--body-file", file];
      return execFileSync("gh", args, { cwd: opts.repo, encoding: "utf8", stdio: "pipe" }).trim();
    }
    const args = ["repos", "pr", "create", "--draft", "--source-branch", opts.branch, "--target-branch", opts.base, "--title", title, "--description", `@${file}`, "--output", "json"];
    if (opts.workItem) args.push("--work-items", opts.workItem);
    return azurePrUrl(az(args, opts.repo));
  });
}
