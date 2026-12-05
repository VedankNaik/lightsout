import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { z } from "zod";

export type Task = { id: string; title: string; body: string; source: string };

const Issue = z.object({ number: z.number(), title: z.string(), body: z.string().nullable() });

const WorkItem = z.object({
  fields: z.object({
    "System.Title": z.string(),
    "System.Description": z.string().nullish(),
    "Microsoft.VSTS.Common.AcceptanceCriteria": z.string().nullish(),
  }),
});

/** Hand text to fn as a temp file outside the Target and worktree, deleted afterwards. */
export function withTempFile<T>(text: string, fn: (file: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "lightsout-"));
  try {
    const file = join(dir, "text.md");
    writeFileSync(file, text);
    return fn(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Run `az`. On Windows az is a .cmd that needs a shell, so args are double-quoted with `"`->`'` and newlines
 * flattened. Long text (PR descriptions, comments) must go through `@file` (withTempFile) so it arrives intact.
 */
export function az(args: string[], cwd: string): string {
  const win = process.platform === "win32";
  const a = win ? args.map((s) => `"${s.replace(/"/g, "'").replace(/\r?\n/g, " ")}"`) : args;
  return execFileSync("az", a, { cwd, encoding: "utf8", stdio: "pipe", shell: win });
}
/** Azure Boards fields are HTML. shortcut: tags and common entities only, no full HTML parser; upgrade if fields come out garbled. */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Build a Task from the JSON of `az boards work-item show`. */
export function parseWorkItem(json: string, id: string): Task {
  const f = WorkItem.parse(JSON.parse(json)).fields;
  const parts = [f["System.Description"], f["Microsoft.VSTS.Common.AcceptanceCriteria"]].filter((h): h is string => !!h).map(htmlToText).filter(Boolean);
  const title = f["System.Title"];
  return { id: `workitem-${id}`, title, body: [`# ${title}`, ...parts].join("\n\n"), source: `azure-boards:${id}` };
}

/** Turn the CLI task argument into a Task. `cwd` is the Target, where `gh` or `az` finds the repo. */
export function loadTask(intake: "text" | "file" | "github" | "azure-boards", ref: string, cwd: string): Task {
  if (intake === "azure-boards") {
    const id = /^\d+$/.exec(ref.trim())?.[0];
    if (!id) throw new Error(`not a work item id: ${ref}`);
    return parseWorkItem(az(["boards", "work-item", "show", "--id", id, "--output", "json"], cwd), id);
  }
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

/** The work item id of an azure-boards Task, if it is one. */
export const workItemOf = (task: Task): string | undefined => /^azure-boards:(\d+)$/.exec(task.source)?.[1];

export function outcomeComment(r: { outcome: string; reason: string; pr?: string; branch: string }): string {
  if (r.pr) return `lightsout opened a draft PR: ${r.pr}`;
  if (r.outcome === "committed") return `lightsout committed the work on branch \`${r.branch}\`.`;
  if (r.outcome === "no-changes") return "lightsout finished without changing anything.";
  return `lightsout ${r.outcome}: ${r.reason}`; // the reason holds the question when the agent asked one
}

export function commentOnWorkItem(cwd: string, id: string, text: string): void {
  withTempFile(text, (file) => az(["boards", "work-item", "update", "--id", id, "--discussion", `@${file}`], cwd));
}

export function commentOnIssue(cwd: string, issue: string, text: string): void {
  execFileSync("gh", ["issue", "comment", issue, "--body", text], { cwd, encoding: "utf8", stdio: "pipe" });
}
