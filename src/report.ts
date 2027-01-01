import { spawnSync } from "node:child_process";
import type { Target } from "./config.ts";
import { existingBaseRef } from "./worktree.ts";
import { defaultHome, listTasks } from "./task.ts";

const git = (cwd: string, args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

interface BaseCommit { sha: string; parents: string[]; subject: string; body: string; at: number }

/** The base's history, read with one `git log`. Reads origin's base (fetched), else the local base; never creates a commit. Empty when the base can't be read. */
function readBase(target: Target): BaseCommit[] {
  const ref = existingBaseRef(target.path, target.base);
  if (!ref) return [];
  const log = git(target.path, ["log", ref, "--format=%H%x1f%P%x1f%s%x1f%B%x1f%ct%x1e"]);
  if (log.status !== 0) return [];
  return log.stdout.split("\x1e").map((r) => r.replace(/^\n/, "")).filter((r) => r.trim()).map((r) => {
    const [sha = "", parents = "", subject = "", body = "", ct = ""] = r.split("\x1f");
    return { sha: sha.trim(), parents: parents.split(" ").filter(Boolean), subject, body, at: Number(ct) * 1000 };
  });
}

const sameSha = (a: string, b: string) => a === b || a.startsWith(b) || b.startsWith(a);

/** Commits that `git revert` undid on the base: each SHA in a "This reverts commit <sha>." line, plus the second parent when that SHA is a merge. */
function revertedShas(commits: BaseCommit[]): string[] {
  const out: string[] = [];
  for (const c of commits) {
    for (const m of c.body.matchAll(/^This reverts commit ([0-9a-f]{7,40})[.,]/gm)) {
      out.push(m[1]!);
      const target = commits.find((x) => sameSha(x.sha, m[1]!));
      if (target?.parents[1]) out.push(target.parents[1]);
    }
  }
  return out;
}

/** The commit on the base where a Task landed: merge of its head, else its head when already in the base, else a merge whose subject ends with /<branch>. */
function landingCommit(commits: BaseCommit[], head: string | undefined, branch: string | undefined): string | undefined {
  if (head) {
    const merge = commits.find((c) => c.parents.length > 1 && c.parents[1] === head);
    if (merge) return merge.sha;
    if (commits.some((c) => c.sha === head)) return head;
    return undefined;
  }
  if (branch) return commits.find((c) => c.parents.length > 1 && c.subject.trimEnd().endsWith(`/${branch}`))?.sha;
  return undefined;
}

const FIX_DAYS = 14;
const isFixSubject = (s: string) => /^fix(:|\()/i.test(s.trim());

/** Fix commits made within FIX_DAYS of a Task landing that changed lines the Task added: a hint, not proof. Blames the lines each fix removed or rewrote and checks whether they came from the Task's own commits. */
function followUpFixes(target: Target, commits: BaseCommit[], landing: string): BaseCommit[] {
  const land = commits.find((c) => c.sha === landing);
  if (!land || !Number.isFinite(land.at)) return [];
  const ref = existingBaseRef(target.path, target.base);
  if (!ref) return [];
  const words = (out: string) => out.split(/\s+/).filter(Boolean);
  const mine = new Set(land.parents.length > 1 ? words(git(target.path, ["rev-list", `${land.parents[0]}..${land.sha}`]).stdout) : [land.sha]);
  const after = new Set(words(git(target.path, ["rev-list", `${land.sha}..${ref}`]).stdout));
  const found: BaseCommit[] = [];
  for (const c of commits) {
    if (!after.has(c.sha) || c.parents.length !== 1 || !isFixSubject(c.subject)) continue;
    if (c.at < land.at || c.at - land.at > FIX_DAYS * 86_400_000) continue;
    const diff = git(target.path, ["diff", "--no-color", "--no-renames", "-U0", c.parents[0]!, c.sha]);
    if (diff.status !== 0) continue;
    let file: string | undefined;
    let hit = false;
    for (const line of diff.stdout.split("\n")) {
      if (line.startsWith("--- ")) file = line === "--- /dev/null" ? undefined : line.slice(6);
      const h = /^@@ -(\d+)(?:,(\d+))? /.exec(line);
      if (!h || !file) continue;
      const n = h[2] === undefined ? 1 : Number(h[2]);
      if (n === 0) continue;
      const from = Number(h[1]);
      const blame = git(target.path, ["blame", "--porcelain", "-L", `${from},${from + n - 1}`, c.parents[0]!, "--", file]);
      if (blame.status !== 0) continue;
      if (blame.stdout.split("\n").some((l) => /^[0-9a-f]{40} /.test(l) && mine.has(l.slice(0, 40)))) { hit = true; break; }
    }
    if (hit) found.push(c);
  }
  return found;
}

const duration = (sec: number) => (sec < 60 ? `${Math.round(sec)}s` : `${Number((sec / 60).toFixed(1))} min`);
const money = (n: number) => `$${n.toFixed(2)}`;

/** "first 60 chars of reason (count)" for each distinct reason. */
function reasons(list: (string | undefined)[]): string {
  const counts = new Map<string, number>();
  for (const r of list) {
    const k = (r ?? "no reason").slice(0, 60);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].map(([k, n]) => `${k} (${n})`).join("; ");
}

/** Deterministic outcome numbers for the Tasks a Target started in the last `days` days. */
export function outcomeLines(targetName: string, target: Target, home = defaultHome(), now = Date.now(), days = 30): string[] {
  const since = now - days * 86_400_000;
  const tasks = listTasks(targetName, home).filter((t) => {
    const at = Date.parse(t.history[0]?.at ?? "");
    return Number.isFinite(at) && at >= since && at <= now;
  });
  if (tasks.length === 0) return [`no Tasks in the last ${days} days`];

  const commits = readBase(target);
  // A landing commit belongs to one Task: Tasks lightsout merged claim theirs first, so a second record sharing a head is not counted again.
  const claimed = new Set<string>();
  const landing = new Map<(typeof tasks)[number], string | undefined>();
  for (const t of [...tasks.filter((x) => x.merged), ...tasks.filter((x) => !x.merged)]) {
    const sha = landingCommit(commits, t.head, t.branch);
    if (sha && !t.merged && claimed.has(sha)) landing.set(t, undefined);
    else {
      landing.set(t, sha);
      if (sha) claimed.add(sha);
    }
  }
  const isMerged = (t: (typeof tasks)[number]) => t.merged || landing.get(t) !== undefined;
  const merged = tasks.filter(isMerged);
  const rest = tasks.filter((t) => !isMerged(t));
  const held = tasks.filter((t) => !t.merged && t.mergeHeld);
  const stopped = rest.filter((t) => !t.mergeHeld && t.state === "stopped");
  const other = rest.length - rest.filter((t) => t.mergeHeld).length - stopped.length;
  const waited = tasks.filter((t) => t.history.some((h) => h.state === "waiting"));

  const sum = (l: typeof tasks) => l.reduce((s, t) => s + t.costUsd, 0);
  const mergedCost = sum(merged);
  const perMerged = merged.length ? `${money(mergedCost / merged.length)} per merged Task` : "no merged Tasks to average";
  const unknown = tasks.reduce((n, t) => n + (t.unknownCostCalls ?? 0), 0);
  const lines = [
    `Tasks ${tasks.length}: merged ${merged.length}, held ${held.length}, stopped ${stopped.length}, other ${other}`,
    `cost ${money(sum(tasks))} total, ${perMerged}, ${money(sum(rest))} on Tasks that didn't merge${unknown ? `; cost unknown for ${unknown} timed-out call${unknown === 1 ? "" : "s"}, counted at their full budget, so the real cost is lower` : ""}`,
  ];

  const reverts = merged.length ? revertedShas(commits) : [];
  const reverted = merged.filter((t) => [landing.get(t), t.head].some((sha) => sha && reverts.some((r) => sameSha(sha, r)))).length;
  lines.push(`reverted ${reverted} of ${merged.length} merged${merged.length ? ` (${Math.round((reverted / merged.length) * 100)}%)` : ""}`);
  if (merged.length) {
    const fixed = merged.map((t) => ({ t, fixes: landing.get(t) ? followUpFixes(target, commits, landing.get(t)!) : [] })).filter((x) => x.fixes.length);
    lines.push(`follow-up fixes ${fixed.length} of ${merged.length} merged (a \`fix:\` commit within ${FIX_DAYS} days that changed lines the Task added; a hint, check the commits)`);
    for (const { t, fixes } of fixed) for (const f of fixes) lines.push(`  ${t.task.id}: ${f.sha.slice(0, 8)} ${f.subject}`);
  }
  if (held.length) lines.push(`held ${held.length}: ${reasons(held.map((t) => t.mergeHeld))}`);
  if (waited.length) lines.push(`waited for a person ${waited.length}`);
  if (stopped.length) lines.push(`stopped ${stopped.length}: ${reasons(stopped.map((t) => t.reason))}`);
  const rejected = tasks.filter((t) => !isMerged(t) && (t.mergeHeld || t.state === "stopped"));
  lines.push(`marked wrong ${rejected.filter((t) => t.markedWrong).length} of ${rejected.length} rejected (stopped or held)`);

  const totals = new Map<string, { costUsd: number; seconds: number }>();
  const withStages = tasks.filter((t) => t.stages);
  for (const t of withStages) for (const [k, v] of Object.entries(t.stages!)) {
    const e = totals.get(k) ?? { costUsd: 0, seconds: 0 };
    totals.set(k, { costUsd: e.costUsd + v.costUsd, seconds: e.seconds + v.seconds });
  }
  if (totals.size === 0) lines.push("cost and time per stage: no data yet (older records don't have it)");
  else {
    const note = withStages.length < tasks.length ? ` (${withStages.length} of ${tasks.length} Tasks have it)` : "";
    lines.push(`cost and time per stage${note}:`);
    const all = [...totals.values()].reduce((s, v) => s + v.costUsd, 0);
    for (const [k, v] of [...totals].sort((a, b) => b[1].costUsd - a[1].costUsd || b[1].seconds - a[1].seconds))
      lines.push(`  ${k}: ${money(v.costUsd)}${all > 0 ? ` (${Math.round((v.costUsd / all) * 100)}%)` : ""}, ${duration(v.seconds)}`);
  }
  return lines;
}
