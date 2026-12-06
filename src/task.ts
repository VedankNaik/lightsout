import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { Assumption } from "./result.ts";

export const STATES = ["intake", "seal", "plan", "build", "verify", "ship", "waiting", "done", "stopped"] as const;
export type State = (typeof STATES)[number];

const TaskRecord = z.object({
  target: z.string(),
  runId: z.string(),
  task: z.object({ id: z.string(), title: z.string(), body: z.string(), source: z.string(), url: z.string().optional() }),
  state: z.enum(STATES),
  branch: z.string(),
  worktree: z.string(),
  /** The ref the Run started from. */
  base: z.string(),
  runDir: z.string(),
  sessionId: z.string().optional(),
  waitingFor: z.object({ kind: z.enum(["question", "plan"]), text: z.string(), risk: z.enum(["low", "high"]).optional(), default: z.string().optional() }).optional(),
  /** The "blocked until someone answers" comment was posted for the current question. */
  blockedPosted: z.boolean().optional(),
  /** Assumptions lightsout made itself (a timed-out question); merged with the agent's on delivery. */
  lightsoutAssumptions: z.array(Assumption).optional(),
  /** A reply to hand the resumed agent session on the next build. */
  reply: z.string().optional(),
  /** `run --plan` / `--no-plan`: this Task's plan gate, overriding the Target's `planGate`. */
  plan: z.boolean().optional(),
  costUsd: z.number(),
  pr: z.string().optional(),
  /** The PR was merged by lightsout (ADR 0012). */
  merged: z.boolean().optional(),
  /** Why the merge failed; the PR stays open. */
  mergeError: z.string().optional(),
  reason: z.string().optional(),
  summary: z.string().optional(),
  /** The sealed test files kept in `<run folder>/sealed/`, with their hashes. */
  sealed: z.array(z.object({ path: z.string(), sha256: z.string() })).optional(),
  assumptions: z.array(Assumption).optional(),
  statusCommentId: z.string().optional(),
  commentError: z.string().optional(),
  /** Why the last ping failed on some channel. */
  pingError: z.string().optional(),
  history: z.array(z.object({ state: z.enum(STATES), at: z.string() })),
});
export type TaskRecord = z.infer<typeof TaskRecord>;

/** The agent's assumptions plus the ones lightsout made. */
export const allAssumptions = (r: TaskRecord) => [...(r.assumptions ?? []), ...(r.lightsoutAssumptions ?? [])];

export const defaultHome = () => join(homedir(), ".lightsout");
const dirOf = (home: string, target: string) => join(home, "tasks", target);

export function saveTask(rec: TaskRecord, home = defaultHome()): void {
  mkdirSync(dirOf(home, rec.target), { recursive: true });
  writeFileSync(join(dirOf(home, rec.target), `${rec.runId}.json`), JSON.stringify(rec, null, 2));
}

export function loadTaskRecord(target: string, runId: string, home = defaultHome()): TaskRecord {
  return TaskRecord.parse(JSON.parse(readFileSync(join(dirOf(home, target), `${runId}.json`), "utf8")));
}

/** Records of one target, or of all when none is given, oldest first. */
export function listTasks(target?: string, home = defaultHome()): TaskRecord[] {
  const root = join(home, "tasks");
  if (!existsSync(root)) return [];
  const targets = target ? [target] : readdirSync(root);
  return targets
    .flatMap((t) => (existsSync(dirOf(home, t)) ? readdirSync(dirOf(home, t)).filter((f) => f.endsWith(".json")).map((f) => loadTaskRecord(t, f.slice(0, -5), home)) : []))
    .sort((a, b) => a.runId.localeCompare(b.runId));
}

const ago = (ms: number) => (ms < 3_600_000 ? `${Math.max(0, Math.floor(ms / 60_000))}m` : ms < 86_400_000 ? `${Math.floor(ms / 3_600_000)}h` : `${Math.floor(ms / 86_400_000)}d`);

/** One line per Task that isn't done: target, run id, state, age, title, what it waits for. */
export function statusLines(target?: string, home = defaultHome(), now = Date.now()): string[] {
  return listTasks(target, home)
    .filter((r) => r.state !== "done")
    .map((r) => {
      const first = r.waitingFor?.text.split("\n").map((l) => l.replace(/[*#]/g, "").trim()).find((l) => l && l !== "Plan") ?? "";
      const w = r.waitingFor ? ` | waiting for ${r.waitingFor.kind}: ${first.slice(0, 80)}` : "";
      return `${r.target} ${r.runId} ${r.state} ${ago(now - Date.parse(r.history[0].at))} ${r.task.title}${w}`;
    });
}
