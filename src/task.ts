import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { lastActivityIn, readFeed } from "./activity.ts";
import { Assumption } from "./result.ts";

export const STATES = ["intake", "seal", "plan", "build", "verify", "ship", "waiting", "done", "stopped"] as const;
export type State = (typeof STATES)[number];

/** The record layout this version writes. Bump it with a migration step in `migrate` when the layout changes. */
export const RECORD_VERSION = 1;

const TaskRecord = z.object({
  /** Layout version of the record; absent on records written before versions existed (treated as 0). */
  schemaVersion: z.number().optional(),
  target: z.string(),
  runId: z.string(),
  task: z.object({ id: z.string(), title: z.string(), body: z.string(), source: z.string(), url: z.string().optional() }),
  state: z.enum(STATES),
  branch: z.string(),
  worktree: z.string(),
  /** The ref the Run started from. */
  base: z.string(),
  /** The full commit id `base` pointed at when the Task started. Absent on older records. */
  baseSha: z.string().optional(),
  runDir: z.string(),
  sessionId: z.string().optional(),
  waitingFor: z.object({ kind: z.enum(["question", "plan"]), text: z.string(), risk: z.enum(["low", "high"]).optional(), default: z.string().optional() }).optional(),
  /** The "blocked until someone answers" comment was posted for the current question. */
  blockedPosted: z.boolean().optional(),
  /** Assumptions lightsout made itself (a timed-out question); merged with the agent's on delivery. */
  lightsoutAssumptions: z.array(Assumption).optional(),
  /** A reply to hand the resumed agent session on the next build. */
  reply: z.string().optional(),
  /** How `reply` is framed for the agent: a raw answer to a question. Unset: `reply` is used as is. */
  replyKind: z.enum(["answer"]).optional(),
  /** The plan the person approved and the last question asked, kept so a build can start a fresh session if the old one is gone. */
  approvedPlan: z.string().optional(),
  askedQuestion: z.string().optional(),
  /** `run --plan` / `--no-plan`: this Task's plan gate, overriding the Target's `planGate`. */
  plan: z.boolean().optional(),
  costUsd: z.number(),
  /** Calls whose cost was unknown (timed out); each was counted in `costUsd` at its full remaining budget. */
  unknownCostCalls: z.number().optional(),
  /** `costUsd` spent per local day (YYYY-MM-DD), for the daily limit. Older records lack it; see `spentOnDay`. */
  costByDay: z.record(z.string(), z.number()).optional(),
  /** Last `total_cost_usd` seen per agent session; a resumed session reports its running total, so a run's own cost is the difference. */
  sessionCosts: z.record(z.string(), z.number()).optional(),
  pr: z.string().optional(),
  /** The commit lightsout delivered; auto-merge only merges this one. */
  head: z.string().optional(),
  review: z.object({ head:z.string(), base:z.string(), notes:z.string() }).optional(),
  /** The PR was merged by lightsout (ADR 0012). */
  merged: z.boolean().optional(),
  /** The base commit the Task branch was last synced with (ADR 0014); the merge hold diffs from it. */
  syncedBase: z.string().optional(),
  /** How often `ship` sent the Task back to `verify` because the base had moved. */
  resyncs: z.number().optional(),
  /** Files the agent resolved merge conflicts in. */
  resolvedFiles: z.array(z.string()).optional(),
  /** Builder files moved off a sealed test's path. */
  renamedFiles: z.array(z.object({ from: z.string(), to: z.string() })).optional(),
  /** The last fetch of the base failed with this. */
  syncError: z.string().optional(),
  /** Why auto-merge was held for a person's look; the PR stays a draft. */
  mergeHeld: z.string().optional(),
  /** The agent review of a held PR (ADR 0016). */
  heldReview: z.object({ verdict: z.enum(["approve", "concerns"]), notes: z.string() }).optional(),
  /** The merge waits for the PR's checks; `watch` looks again each round until `since` + the time limit. */
  mergePending: z.object({ since: z.string(), note: z.string().optional() }).optional(),
  /** The Target's `afterMerge` command ran once after the merge: whether it passed, and why not. */
  afterMerge: z.object({ ok: z.boolean(), at: z.string(), detail: z.string().optional() }).optional(),
  /** Why the merge failed; the PR stays open. */
  mergeError: z.string().optional(),
  reason: z.string().optional(),
  /** The process working on the Task, while it is in an active state. */
  pid: z.number().optional(),
  host: z.string().optional(),
  summary: z.string().optional(),
  /** `summary` and `assumptions` come from a repair round (they describe its failures, not the change). */
  repairedResult: z.boolean().optional(),
  /** A retry resumed at verify without a new agent run, so `summary` and `assumptions` are from a failed repair round and are left out of the PR. */
  resultStale: z.boolean().optional(),
  /** Why the attempt before the last retry stopped. */
  retriedAfter: z.string().optional(),
  /** How often `watch` retried the Task after a usage limit or network stop. */
  autoRetries: z.number().optional(),
  /** Old name of `autoRetries`; still read when `autoRetries` is missing. */
  limitRetries: z.number().optional(),
  /** The sealed test files kept in `<run folder>/sealed/`, with their hashes. */
  sealed: z.array(z.object({ path: z.string(), sha256: z.string() })).optional(),
  /** How many planted bugs the sealed tests caught (verify, after the fresh check). */
  mutation: z.object({ planted: z.number(), caught: z.number(), survived: z.array(z.object({ file: z.string(), line: z.number(), from: z.string(), to: z.string() })), cutShort: z.boolean() }).optional(),
  assumptions: z.array(Assumption).optional(),
  statusCommentId: z.string().optional(),
  commentError: z.string().optional(),
  /** Why the last ping failed on some channel. */
  pingError: z.string().optional(),
  history: z.array(z.object({ state: z.enum(STATES), at: z.string() })),
  /** A bench replay (ADR 0017): no plan gate, questions become Assumptions, no base sync, stops after verify, nothing leaves the machine. Its record lives in the run folder, not in `tasks/`. */
  bench: z.boolean().optional(),
  /** Agent turns used so far, summed over every call. */
  turns: z.number().optional(),
  /** Cost and wall time per stage (seal, plan, build, gate, sealed, repair, fresh, reviews, strength, heldReview, sync), summed over every attempt. Absent on older records. */
  stages: z.record(z.string(), z.object({ costUsd: z.number(), seconds: z.number() })).optional(),
  /** A person marked this stopped or held Task as wrongly rejected (`lightsout mark <target> <run id> wrong`). */
  markedWrong: z.object({ at: z.string() }).optional(),
  /** Repair rounds the agent was asked for (Gate, sealed tests, fresh checkout). */
  repairRounds: z.number().optional(),
});
export type TaskRecord = z.infer<typeof TaskRecord>;

/** The agent's assumptions plus the ones lightsout made. */
/** The local day of a time, as YYYY-MM-DD. */
export const localDay = (d: Date) => d.toLocaleString("sv").slice(0, 10);

/** What a Task spent on a local day. A record without `costByDay` counts all its cost on the day it started. */
export function spentOnDay(r: TaskRecord, day: string): number {
  if (r.costByDay) return r.costByDay[day] ?? 0;
  const at = r.history[0]?.at;
  return at && localDay(new Date(at)) === day ? r.costUsd : 0;
}

/** Add a call's cost to today's total; `costUsd` is already updated, so older cost without a ledger goes to the day the Task started. */
export function bookDay(r: TaskRecord, amount: number, now = new Date()): void {
  const day = localDay(now);
  if (!r.costByDay) {
    const older = r.costUsd - amount;
    r.costByDay = older > 0 ? { [localDay(new Date(r.history[0]?.at ?? now))]: older } : {};
  }
  r.costByDay[day] = (r.costByDay[day] ?? 0) + amount;
}

const open: { stage: string; cost: number; ms: number }[] = [];

/** Run `fn` and add its cost and time to `rec.stages[stage]`. A stage nested inside another is taken out of the outer one, so nothing counts twice. */
export function timedStage<T>(rec: TaskRecord, stage: string, fn: () => T, now = () => Date.now()): T {
  const frame = { stage, cost: 0, ms: 0 };
  const startCost = rec.costUsd;
  const startAt = now();
  open.push(frame);
  try {
    return fn();
  } finally {
    open.pop();
    const ms = now() - startAt;
    const cost = rec.costUsd - startCost;
    const parent = open.at(-1);
    if (parent) { parent.cost += cost; parent.ms += ms; }
    const prev = rec.stages?.[stage] ?? { costUsd: 0, seconds: 0 };
    rec.stages = { ...rec.stages, [stage]: { costUsd: prev.costUsd + Math.max(0, cost - frame.cost), seconds: prev.seconds + Math.max(0, ms - frame.ms) / 1000 } };
  }
}

/** Mark a stopped or held Task as wrongly rejected. Throws when the Task was not rejected. */
export function markWrong(rec: TaskRecord, now = new Date()): void {
  if (rec.merged || !(rec.state === "stopped" || rec.mergeHeld)) throw new Error(`Task ${rec.runId} was not rejected: only a stopped or held Task can be marked`);
  rec.markedWrong = { at: now.toISOString() };
}

export const allAssumptions = (r: TaskRecord) => [...(r.assumptions ?? []), ...(r.lightsoutAssumptions ?? [])];

export const defaultHome = () => join(homedir(), ".lightsout");
const dirOf = (home: string, target: string) => join(home, "tasks", target);

/** Bring a parsed-JSON record from an older layout up to the current one. Throws on one from a newer version. */
function migrate(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const v = (raw as { schemaVersion?: unknown }).schemaVersion ?? 0;
  if (typeof v !== "number") return raw;
  if (v > RECORD_VERSION) throw new Error(`record has schema version ${v}, newer than this lightsout knows (${RECORD_VERSION})`);
  // Version 0 -> 1: only the version field was added; later layout changes get their steps here.
  return { ...raw, schemaVersion: RECORD_VERSION };
}

const parseRecord = (file: string): TaskRecord => TaskRecord.parse(migrate(JSON.parse(readFileSync(file, "utf8"))));

export function saveTask(rec: TaskRecord, home = defaultHome()): void {
  rec.schemaVersion = RECORD_VERSION;
  if (rec.bench) {
    // Bench records stay out of `tasks/`, so watch, status and pickup never see them.
    mkdirSync(rec.runDir, { recursive: true });
    writeFileSync(join(rec.runDir, "record.json"), JSON.stringify(rec, null, 2));
    return;
  }
  mkdirSync(dirOf(home, rec.target), { recursive: true });
  // Write a temp file and rename it over the record, so a reader in another process never sees a half-written file.
  const file = join(dirOf(home, rec.target), `${rec.runId}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(rec, null, 2));
  for (let i = 0; ; i++) {
    try {
      renameSync(tmp, file);
      return;
    } catch (e) {
      if (i >= 50 || !["EPERM", "EACCES", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      const until = Date.now() + 20;
      while (Date.now() < until); // a reader has the file open on Windows: try again shortly
    }
  }
}

export function loadTaskRecord(target: string, runId: string, home = defaultHome()): TaskRecord {
  return parseRecord(join(dirOf(home, target), `${runId}.json`));
}

type Scan = { tasks: TaskRecord[]; bad: { path: string; error: string }[] };

function scan(target: string | undefined, home: string): Scan {
  const out: Scan = { tasks: [], bad: [] };
  const root = join(home, "tasks");
  if (!existsSync(root)) return out;
  for (const t of target ? [target] : readdirSync(root)) {
    const dir = dirOf(home, t);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      try {
        out.tasks.push(parseRecord(join(dir, f)));
      } catch (e) {
        out.bad.push({ path: join(dir, f), error: (e as Error).message.split("\n")[0] });
      }
    }
  }
  out.tasks.sort((a, b) => a.runId.localeCompare(b.runId));
  return out;
}

/** Records of one target, or of all when none is given, oldest first. A record that can't be read is skipped with a warning naming its file (see `unreadableRecords`). */
export function listTasks(target?: string, home = defaultHome()): TaskRecord[] {
  const { tasks, bad } = scan(target, home);
  for (const b of bad) console.warn(`lightsout: skipping unreadable Task record ${b.path}: ${b.error}`);
  return tasks;
}

/** Paths of the records of a target (or all) that can't be read. Pickup pauses while there are any. */
export function unreadableRecords(target?: string, home = defaultHome()): string[] {
  return scan(target, home).bad.map((b) => b.path);
}

/** Move active records whose process ended (no pid, or pid not alive on this host) to `stopped`. A record from another host is left alone. No ticket comment or ping. */
export function stopInterrupted(target?: string, home = defaultHome()): void {
  for (const r of listTasks(target, home)) {
    if (r.state === "waiting" || r.state === "done" || r.state === "stopped") continue;
    if (r.pid !== undefined && r.host !== hostname()) continue;
    if (r.pid !== undefined) {
      try {
        process.kill(r.pid, 0);
        continue;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ESRCH") continue; // EPERM: alive, owned by someone else
      }
    }
    r.state = "stopped";
    r.reason = "interrupted: lightsout's process ended mid-run; use retry";
    r.pid = r.host = undefined;
    r.history.push({ state: "stopped", at: new Date().toISOString() });
    saveTask(r, home);
  }
}

const ago = (ms: number) => (ms < 60_000 ? `${Math.max(0, Math.floor(ms / 1000))}s` : ms < 3_600_000 ? `${Math.floor(ms / 60_000)}m` : ms < 86_400_000 ? `${Math.floor(ms / 3_600_000)}h` : `${Math.floor(ms / 86_400_000)}d`);

/** One line per Task that isn't done: target, run id, state, time in it, title, age, last Activity, what it waits for. */
export function statusLines(target?: string, home = defaultHome(), now = Date.now()): string[] {
  stopInterrupted(target, home);
  const feeds = new Map<string, string[]>(); // each Target's feed is read once, however many Tasks are open
  return listTasks(target, home)
    .filter((r) => r.state !== "done")
    .map((r) => {
      const first = r.waitingFor?.text.split("\n").map((l) => l.replace(/[*#]/g, "").trim()).find((l) => l && l !== "Plan") ?? "";
      const w = r.waitingFor ? ` | waiting for ${r.waitingFor.kind}: ${first.slice(0, 80)}` : "";
      const last = lastActivityIn(feeds.get(r.target) ?? feeds.set(r.target, readFeed(home, r.target)).get(r.target)!, r.runId);
      const a = last ? ` | last activity ${ago(now - last.at.getTime())} ago: ${last.text}` : "";
      return `${r.target} ${r.runId} ${r.state} ${ago(now - Date.parse(r.history.at(-1)!.at))} ${r.task.title} (${ago(now - Date.parse(r.history[0].at))} old)${a}${w}`;
    });
}
