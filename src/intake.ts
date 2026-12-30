import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { z } from "zod";

/** `url` is the ticket's link; text and file Tasks have none. */
export type Task = { id: string; title: string; body: string; source: string; url?: string };

const Issue = z.object({ number: z.number(), title: z.string(), body: z.string().nullable(), url: z.string().optional() });

const WorkItem = z.object({
  _links: z.object({ html: z.object({ href: z.string() }).optional() }).optional(),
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

/** Quote one argument for cmd.exe. cmd expands %VAR% even inside double quotes, so `%` becomes " percent" (an env var would let a `"` break out). */
export function winQuote(s: string): string {
  return `"${s.replace(/"/g, "'").replace(/%/g, " percent").replace(/\r?\n/g, " ")}"`;
}

/**
 * Run `az`. On Windows az is a .cmd that needs a shell, so args are double-quoted with `"`->`'` and newlines
 * flattened. Long text (PR descriptions, comments) must go through `@file` (withTempFile) so it arrives intact.
 */
export function az(args: string[], cwd: string): string {
  const win = process.platform === "win32";
  const a = win ? args.map(winQuote) : args;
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
  const wi = WorkItem.parse(JSON.parse(json));
  const f = wi.fields;
  const parts = [f["System.Description"], f["Microsoft.VSTS.Common.AcceptanceCriteria"]].filter((h): h is string => !!h).map(htmlToText).filter(Boolean);
  const title = f["System.Title"];
  return { id: `workitem-${id}`, title, body: [`# ${title}`, ...parts].join("\n\n"), source: `azure-boards:${id}`, url: wi._links?.html?.href ?? `azure-boards:${id}` };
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
  const out = execFileSync("gh", ["issue", "view", n, "--json", "number,title,body,url"], { cwd, encoding: "utf8", stdio: "pipe" });
  const issue = Issue.parse(JSON.parse(out));
  return { id: `issue-${issue.number}`, title: issue.title, body: `# ${issue.title}\n\n${issue.body ?? ""}`, source: `github:${issue.number}`, url: issue.url };
}

/** Open issues matching a GitHub search string. */
export function listIssues(cwd: string, search: string): { number: number; title: string; body: string }[] {
  const out = execFileSync("gh", ["issue", "list", "--search", search, "--state", "open", "--json", "number,title,body", "--limit", "100"], { cwd, encoding: "utf8", stdio: "pipe" });
  return z.array(Issue.pick({ number: true, title: true, body: true })).parse(JSON.parse(out)).map((i) => ({ ...i, body: i.body ?? "" }));
}

export function issueState(cwd: string, n: number): string {
  return z.object({ state: z.string() }).parse(JSON.parse(execFileSync("gh", ["issue", "view", String(n), "--json", "state"], { cwd, encoding: "utf8", stdio: "pipe" }))).state;
}

/** GitHub dependency links are separate from references in an issue body. */
export function openBlockers(cwd: string, n: number): number[] {
  const out = execFileSync("gh", ["api", `repos/{owner}/{repo}/issues/${n}/dependencies/blocked_by`, "--paginate", "--slurp"], { cwd, encoding:"utf8", stdio:"pipe" });
  const dependency = z.object({ number: z.number(), state: z.enum(["open","closed"]) });
  return z.array(z.array(dependency)).parse(JSON.parse(out)).flat().filter(d => d.state === "open").map(d => d.number);
}

/**
 * The issue numbers a ticket text names as blockers: `Blocked by #1, #2`, `Blocked by #1 and #2`, `Blocked by: #1`,
 * and list items under a `## Blocked by` heading (the list ends at the next heading).
 */
export function blockersOf(body: string): number[] {
  const found: number[] = [];
  const nums = (t: string) => { for (const x of t.matchAll(/#(\d+)/g)) found.push(Number(x[1])); };
  for (const m of body.matchAll(/blocked by\s*:?\s*(#\d+(?:\s*(?:,\s*(?:and\s+)?|&|\band\b)\s*#\d+)*)/gi)) nums(m[1]);
  let inSection = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s{0,3}#{1,6}\s/.test(line)) inSection = /^\s{0,3}#{1,6}\s+blocked by\s*:?\s*#*\s*$/i.test(line);
    else if (inSection && /^\s*(?:[-*+]|\d+[.)])\s/.test(line)) nums(line);
  }
  return [...new Set(found)];
}

/** The issue number of a github Task, if it is one. */
export const issueOf = (task: Task): string | undefined => /^github:(\d+)$/.exec(task.source)?.[1];

/** The work item id of an azure-boards Task, if it is one. */
export const workItemOf = (task: Task): string | undefined => /^azure-boards:(\d+)$/.exec(task.source)?.[1];

export const STATUS_MARK = "<!-- lightsout -->";

/** A question on the ticket as its own comment, ending with the marker. */
export const questionComment = (q: { text: string; risk: string; default?: string }): string =>
  `lightsout has a question:\n\n${q.text}\n\nRisk: ${q.risk}${q.default ? `\nRecommended default: ${q.default}` : ""}\n\n${STATUS_MARK}`;

/** A note from lightsout on the ticket (timeout outcomes), marked so it is never read as a reply. */
export const noteComment = (text: string): string => `lightsout: ${text}\n\n${STATUS_MARK}`;

/** A plan on the ticket as its own comment, ending with the marker. */
export const planComment = (plan: string): string => `lightsout plan:\n\n${plan}\n\nReply "approve" to build it, or reply with changes to get a new plan.\n\n${STATUS_MARK}`;

/** True when the reply is only an approval word, ignoring case, whitespace and punctuation. */
export const isApproval = (reply: string): boolean => /^[\s\p{P}]*(approve|approved|lgtm|yes|go|ok)[\s\p{P}]*$/iu.test(reply);

/** The comment bodies of a ticket in order. Text and file Tasks have none. Azure bodies are HTML, turned to text unless marked. */
export function fetchComments(cwd: string, source: string): string[] {
  const issue = /^github:(\d+)$/.exec(source)?.[1];
  const item = /^azure-boards:(\d+)$/.exec(source)?.[1];
  if (item) {
    const out = az(["devops", "invoke", "--area", "wit", "--resource", "comments", "--route-parameters", `workItemId=${item}`, "--api-version", "7.1-preview", "--output", "json"], cwd);
    const list = z.object({ comments: z.array(z.object({ text: z.string() })) }).parse(JSON.parse(out)).comments;
    return list.map((c) => (c.text.includes(STATUS_MARK) ? c.text : htmlToText(c.text)));
  }
  if (!issue) return [];
  const out = execFileSync("gh", ["api", `repos/{owner}/{repo}/issues/${issue}/comments`, "--paginate", "--slurp"], { cwd, encoding: "utf8", stdio: "pipe" });
  return z.array(z.array(z.object({ body: z.string() }))).parse(JSON.parse(out)).flat().map((c) => c.body);
}

/** The replies: unmarked comments after the last marked one (lightsout's question comes after its status comments). */
export function repliesAfterQuestion(bodies: string[]): string[] {
  const last = bodies.map((b) => b.includes(STATUS_MARK)).lastIndexOf(true);
  // No lightsout comment means the question never reached the ticket, so older comments aren't answers.
  if (last === -1) return [];
  return bodies.slice(last + 1).filter((b) => !b.includes(STATUS_MARK));
}

/** The one status comment on a ticket: the state, the PR link or the reason when there is one, then the marker. */
export function statusComment(state: string, r: { pr?: string; reason?: string; merged?: boolean; mergeHeld?: string } = {}): string {
  const extra = r.pr ? `\n\n${r.merged ? "merged: " : ""}${r.pr}${r.mergeHeld ? `\n\nmerge held: ${r.mergeHeld}` : ""}` : r.reason ? `\n\n${r.reason}` : "";
  return `lightsout: **${state}**${extra}\n\n${STATUS_MARK}`;
}

/**
 * Create the status comment, or edit it when `id` is given. GitHub comments are edited in place (`gh` fills
 * {owner}/{repo} from cwd); Azure Boards can't edit one, so each call adds a discussion comment. Returns the comment id, if any.
 */
export function postStatus(cwd: string, source: string, text: string, id?: string): string | undefined {
  const issue = /^github:(\d+)$/.exec(source)?.[1];
  const item = /^azure-boards:(\d+)$/.exec(source)?.[1];
  if (item) {
    withTempFile(text, (file) => az(["boards", "work-item", "update", "--id", item, "--discussion", `@${file}`], cwd));
    return undefined;
  }
  if (!issue) return undefined;
  const args = id ? ["-X", "PATCH", `repos/{owner}/{repo}/issues/comments/${id}`] : [`repos/{owner}/{repo}/issues/${issue}/comments`];
  const out = execFileSync("gh", ["api", ...args, "-f", `body=${text}`], { cwd, encoding: "utf8", stdio: "pipe" });
  return String((JSON.parse(out) as { id: number }).id);
}

