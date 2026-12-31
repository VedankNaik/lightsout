import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommands } from "./gate.ts";
import { git, gitOk } from "./git.ts";

export type Mutation = { planted: number; caught: number; survived: { file: string; line: number; from: string; to: string }[]; cutShort: boolean };
export type Candidate = { file: string; line: number; from: string; to: string; col: number };

export const MUTATION_TIME_LIMIT_MS = 10 * 60_000;

const SWAP: Record<string, string> = { "===": "!==", "!==": "===", "==": "!=", "!=": "==", "<=": ">", ">": "<=", ">=": "<", "<": ">=", "&&": "||", "||": "&&", true: "false", false: "true" };
// Longest operators first; `=>`, `->`, `<<` and `>>` are not comparisons; a number inside a word, a decimal or a quote is not a literal.
const TOKEN = /===|!==|==|!=|<=|>=|&&|\|\||\btrue\b|\bfalse\b|(?<![<>=-])>(?![>=])|(?<!<)<(?![<=])|(?<![\w.$"'`#])\d+(?![\w.])/g;

/** Test files and lines that carry no code are never mutated. */
export const isTestPath = (p: string) => /\.(test|spec)\./.test(p) || /(^|\/)tests?\//.test(p);
/** Documentation and plain data files: no test can catch a bug planted there. */
export const isNonCodePath = (p: string) => /\.(md|markdown|mdx|txt|rst|adoc|json|jsonc|json5|ya?ml|toml|lock|lockb|csv|tsv|ini|cfg|env)$/i.test(p) || /(^|\/)(package-lock\.json|LICENSE|CHANGELOG|README)$/i.test(p);
export const isCommentLine = (text: string) => /^(\/\/|#|\*)/.test(text.trim());

/** Every single-edit bug that one line allows, left to right. */
export function editsOnLine(text: string): { from: string; to: string; col: number }[] {
  const out: { from: string; to: string; col: number }[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const from = m[0];
    out.push({ from, to: /^\d+$/.test(from) ? `${from} + 1` : SWAP[from], col: m.index! });
  }
  return out;
}

/** Added or changed lines per file from `git diff -U0`, in file and line order. */
export function parseChangedLines(diff: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  let file = "";
  for (const l of diff.split(/\r?\n/)) {
    if (l.startsWith("+++ ")) { file = l.startsWith("+++ b/") ? l.slice(6) : ""; continue; }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (h && file) {
      const start = Number(h[1]);
      const n = h[2] === undefined ? 1 : Number(h[2]);
      const lines = out.get(file) ?? [];
      for (let i = 0; i < n; i++) lines.push(start + i);
      out.set(file, lines);
    }
  }
  return out;
}

/** Candidates in file and line order, then spread round-robin across files up to `cap`. Same input, same list. */
export function pickCandidates(perFile: Map<string, Candidate[]>, cap: number): Candidate[] {
  const queues = [...perFile.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, c]) => [...c]).filter((c) => c.length);
  const out: Candidate[] = [];
  while (out.length < cap && queues.some((q) => q.length)) {
    for (const q of queues) if (q.length && out.length < cap) out.push(q.shift()!);
  }
  return out;
}

/** Plants the bugs one at a time in a fresh detached checkout of HEAD and runs the sealed command against each. Never touches `worktree`'s files. */
export function mutationRun(o: {
  worktree: string;
  base: string;
  setup: string[];
  sealedCommand: string;
  sealedPaths: string[];
  cap: number;
  timeLimitMs?: number;
  /** Time limit for the setup commands. */
  setupTimeoutMs?: number;
  /** Removes the temporary directory; replaceable so a test can make it fail. */
  removeDir?: (dir: string) => void;
}): Mutation | undefined {
  const deadline = Date.now() + (o.timeLimitMs ?? MUTATION_TIME_LIMIT_MS);
  const dir = mkdtempSync(join(tmpdir(), "lightsout-mutate-"));
  const path = join(dir, "checkout");
  try {
    git(o.worktree, ["worktree", "add", "-q", "--detach", path, "HEAD"]);
    if (!runCommands(path, o.setup, { timeoutMs: o.setupTimeoutMs }).ok) return undefined;
    const sealed = new Set(o.sealedPaths);
    const changed = parseChangedLines(git(path, ["-c", "core.quotepath=false", "diff", "-U0", "--ignore-cr-at-eol", "--no-color", "--no-ext-diff", "--no-renames", `${o.base}..HEAD`]));
    const perFile = new Map<string, Candidate[]>();
    for (const [file, lines] of changed) {
      if (isTestPath(file) || isNonCodePath(file) || sealed.has(file)) continue;
      let text: string[];
      try { text = readFileSync(join(path, file), "utf8").split("\n"); } catch { continue; }
      const cands: Candidate[] = [];
      for (const n of lines) {
        const t = text[n - 1];
        if (t === undefined || isCommentLine(t)) continue;
        for (const e of editsOnLine(t)) cands.push({ file, line: n, ...e });
      }
      if (cands.length) perFile.set(file, cands);
    }
    const result: Mutation = { planted: 0, caught: 0, survived: [], cutShort: false };
    for (const c of pickCandidates(perFile, o.cap)) {
      const left = deadline - Date.now();
      if (left <= 0) { result.cutShort = true; break; }
      const abs = join(path, c.file);
      const lines = readFileSync(abs, "utf8").split("\n");
      const t = lines[c.line - 1];
      lines[c.line - 1] = t.slice(0, c.col) + c.to + t.slice(c.col + c.from.length);
      writeFileSync(abs, lines.join("\n"));
      let r: ReturnType<typeof runCommands>;
      try { r = runCommands(path, [o.sealedCommand], { timeoutMs: left }); } finally { git(path, ["checkout", "--", c.file]); }
      // No exit status means the time ran out mid-run: that run says nothing.
      if (r.status === null) { result.cutShort = true; break; }
      result.planted++;
      if (r.status !== 0) result.caught++;
      else result.survived.push({ file: c.file, line: c.line, from: c.from, to: c.to });
    }
    return result;
  } finally {
    gitOk(o.worktree, ["worktree", "remove", "--force", path]);
    // A folder that cannot be removed (Windows EPERM) must never replace the result.
    try { (o.removeDir ?? ((d) => rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })))(dir); }
    catch (e) { console.error(`verify: could not remove temporary folder ${dir}: ${e instanceof Error ? e.message : String(e)}`); }
    gitOk(o.worktree, ["worktree", "prune"]);
  }
}

/** The PR body section. */
export function mutationSection(m: Mutation): string {
  const head = "## Sealed test strength\n\n";
  const cut = m.cutShort ? "\n\nThe run was cut short (time limit or a timed-out run); only the bugs that ran are counted." : "";
  if (!m.planted && !m.cutShort) return `${head}No candidate line was found among the changed lines, so the strength of the sealed tests was not measured.\n\n`;
  const survivors = m.survived.length ? `\n\nSurvived:\n\n${m.survived.map((s) => `- \`${s.file}:${s.line}\`, \`${s.from}\` → \`${s.to}\``).join("\n")}\n\nA survivor can be an edit that changes nothing, so judge each one.` : "";
  return `${head}The sealed tests caught ${m.caught} of ${m.planted} planted bugs.${survivors}${cut}\n\n`;
}
