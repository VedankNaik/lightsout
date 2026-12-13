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

/** Mark a draft GitHub PR ready and merge it (only at commit `sha`), deleting the branch. Throws on failure. */
export function mergePr(repo: string, url: string, sha: string): void {
  for (const args of mergeArgs(url, sha)) execFileSync("gh", args, { cwd: repo, encoding: "utf8", stdio: "pipe" });
}

/** Push the branch (`branch`, `pr`) and open a draft PR (`pr`). Returns the PR URL, if any; throws on failure. */
export function deliver(opts: { delivery: "branch" | "pr"; repo: string; worktree: string; branch: string; base: string; task: string; body: string; workItem?: string }): string | undefined {
  // The branch is this Run's own; a retry may have rewritten what an earlier attempt pushed. The lease still refuses someone else's push.
  git(opts.worktree, ["push", "--force-with-lease", "origin", opts.branch]);
  if (opts.delivery !== "pr") return undefined;
  // GitHub rejects titles over 256 characters.
  const title = opts.task.split(/\r?\n/)[0].trim().slice(0, 256);
  const azure = isAzureRemote(git(opts.worktree, ["remote", "get-url", "origin"]));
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
