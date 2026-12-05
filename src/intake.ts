import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { z } from "zod";

export type Task = { id: string; title: string; body: string; source: string };

const Issue = z.object({ number: z.number(), title: z.string(), body: z.string().nullable() });

/** Turn the CLI task argument into a Task. `cwd` is the Target, where `gh` finds the repo. */
export function loadTask(intake: "text" | "file" | "github", ref: string, cwd: string): Task {
  if (intake === "text") return { id: "text", title: ref.split(/\r?\n/)[0].trim(), body: ref, source: "text" };
  if (intake === "file") {
    const body = readFileSync(ref, "utf8");
    const title = /^# +(.+?)\s*$/m.exec(body)?.[1] ?? basename(ref);
    return { id: `file-${basename(ref)}`, title, body, source: ref };
  }
  const n = /^#?(\d+)$/.exec(ref.trim())?.[1];
  if (!n) throw new Error(`not an issue number: ${ref}`);
  const out = execFileSync("gh", ["issue", "view", n, "--json", "number,title,body"], { cwd, encoding: "utf8", stdio: "pipe" });
  const issue = Issue.parse(JSON.parse(out));
  return { id: `issue-${issue.number}`, title: issue.title, body: `# ${issue.title}\n\n${issue.body ?? ""}`, source: `github:${issue.number}` };
}

/** The issue number of a github Task, if it is one. */
export const issueOf = (task: Task): string | undefined => /^github:(\d+)$/.exec(task.source)?.[1];

export function outcomeComment(r: { outcome: string; reason: string; pr?: string; branch: string }): string {
  if (r.pr) return `lightsout opened a draft PR: ${r.pr}`;
  if (r.outcome === "committed") return `lightsout committed the work on branch \`${r.branch}\`.`;
  if (r.outcome === "no-changes") return "lightsout finished without changing anything.";
  return `lightsout ${r.outcome}: ${r.reason}`; // the reason holds the question when the agent asked one
}

export function commentOnIssue(cwd: string, issue: string, text: string): void {
  execFileSync("gh", ["issue", "comment", issue, "--body", text], { cwd, encoding: "utf8", stdio: "pipe" });
}
