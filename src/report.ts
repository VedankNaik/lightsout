import { spawnSync } from "node:child_process";
import type { Target } from "./config.ts";
import { defaultHome, listTasks } from "./task.ts";

const git = (cwd: string, args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

/** Commits that `git revert` undid on the base: each SHA in a "This reverts commit <sha>." line, plus the second parent when that SHA is a merge. Local git only. */
export function revertedHeads(target: Target): Set<string> {
  const log = git(target.path, ["log", target.base, "--format=%B"]);
  const out = new Set<string>();
  if (log.status !== 0) return out;
  for (const m of log.stdout.matchAll(/^This reverts commit ([0-9a-f]{7,40})[.,]/gm)) {
    out.add(m[1]);
    const parent = git(target.path, ["rev-parse", "--verify", "--quiet", `${m[1]}^2`]);
    if (parent.status === 0 && parent.stdout.trim()) out.add(parent.stdout.trim());
  }
  return out;
}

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

  const merged = tasks.filter((t) => t.merged);
  const rest = tasks.filter((t) => !t.merged);
  const held = rest.filter((t) => t.mergeHeld);
  const stopped = rest.filter((t) => !t.mergeHeld && t.state === "stopped");
  const other = rest.length - held.length - stopped.length;
  const waited = tasks.filter((t) => t.history.some((h) => h.state === "waiting"));

  const sum = (l: typeof tasks) => l.reduce((s, t) => s + t.costUsd, 0);
  const mergedCost = sum(merged);
  const perMerged = merged.length ? `${money(mergedCost / merged.length)} per merged Task` : "no merged Tasks to average";
  const lines = [
    `Tasks ${tasks.length}: merged ${merged.length}, held ${held.length}, stopped ${stopped.length}, other ${other}`,
    `cost ${money(sum(tasks))} total, ${perMerged}, ${money(sum(rest))} on Tasks that didn't merge`,
  ];

  const reverts = merged.length ? revertedHeads(target) : new Set<string>();
  const reverted = merged.filter((t) => t.head && [...reverts].some((r) => t.head === r || t.head!.startsWith(r) || r.startsWith(t.head!))).length;
  lines.push(`reverted ${reverted} of ${merged.length} merged${merged.length ? ` (${Math.round((reverted / merged.length) * 100)}%)` : ""}`);
  if (held.length) lines.push(`held ${held.length}: ${reasons(held.map((t) => t.mergeHeld))}`);
  if (waited.length) lines.push(`waited for a person ${waited.length}`);
  if (stopped.length) lines.push(`stopped ${stopped.length}: ${reasons(stopped.map((t) => t.reason))}`);
  return lines;
}
