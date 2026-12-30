import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

/** A Target's Activity feed. */
export const activityFile = (home: string, target: string) => join(home, `activity-${target}.log`);

/** Append one Activity as "<local time> <text>". At `max` bytes the feed moves to `activity-<target>.1.log`, replacing the old one. */
export function appendActivity(home: string, target: string, text: string, now = new Date(), max = 5 * 1024 * 1024): void {
  const file = activityFile(home, target);
  try {
    mkdirSync(home, { recursive: true });
    if (existsSync(file) && statSync(file).size >= max) renameSync(file, file.replace(/\.log$/, ".1.log"));
    // "sv" formats as 2026-12-13 14:03:05, which sorts and reads back with new Date().
    appendFileSync(file, `${now.toLocaleString("sv")} ${text}\n`);
  } catch {} // the feed is for watching: a lost line must never stop a Run or lose an agent's result
}

/** A Target's feed split into lines; empty when there is none. Read it once and pass it to `lastActivityIn` for each Run. */
export function readFeed(home: string, target: string): string[] {
  const file = activityFile(home, target);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
}

/** The newest Activity of a Run in already-read feed lines, written as "<time> <source> <run id> <text>". */
export function lastActivityIn(lines: string[], runId: string): { at: Date; text: string } | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(/^(\S+ \S+) \S+ (\S+) (.*)$/);
    if (m && m[2] === runId) return { at: new Date(m[1]), text: m[3] };
  }
  return undefined;
}

/** The newest Activity of a Run. */
export const lastActivity = (home: string, target: string, runId: string) => lastActivityIn(readFeed(home, target), runId);
