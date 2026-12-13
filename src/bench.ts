import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { advance, NETWORK_STOP, retry, type Deps } from "./run.ts";
import { defaultHome, listTasks, saveTask, type TaskRecord } from "./task.ts";

export type BenchEntry = {
  runId: string;
  task: { id: string; title: string; body: string; source: string };
  baseSha: string;
  sealed: { path: string; sha256: string; content: string }[];
};

const SEALED_COMMIT_MESSAGE = "Add sealed acceptance tests";

/**
 * The commit a Task started from: `baseSha` when saved, else where the PR branch left the base. The sealed tests are
 * committed after the build, so the sealed commit's parent already holds the fix. Instead walk the head's first-parent
 * line (builds, "Merge main into the Task branch" merges, the sealed commit) back to the first commit on the base's
 * first-parent line. Holds because lightsout merges PRs with `--merge` (delivery.ts); a squash merge would break it.
 */
function baseOf(rec: TaskRecord, repo: string): string {
  if (rec.baseSha) return rec.baseSha;
  if (!rec.head) throw new Error("no baseSha and no head to find where the branch started");
  const firstParents = (ref: string) => {
    try {
      return git(repo, ["rev-list", "--first-parent", ref]).split(/\r?\n/).filter(Boolean);
    } catch (e) {
      throw new Error(`cannot read ${ref} in ${repo}: ${(e as Error).message.split("\n")[0]}`);
    }
  };
  const onBase = new Set(firstParents(rec.base));
  const branch = firstParents(rec.head);
  if (onBase.has(rec.head)) throw new Error(`head ${rec.head} is on ${rec.base} itself, so where the branch started is unknown`);
  const fork = branch.find((c) => onBase.has(c));
  if (!fork) throw new Error(`head ${rec.head} never meets ${rec.base}'s first-parent line`);
  if (!branch.slice(0, branch.indexOf(fork)).some((c) => git(repo, ["log", "-1", "--format=%s", c]) === SEALED_COMMIT_MESSAGE)) {
    throw new Error(`no "${SEALED_COMMIT_MESSAGE}" commit on the branch of ${rec.head}`);
  }
  return fork;
}

function entryOf(rec: TaskRecord, repo: string): BenchEntry {
  const sealed = (rec.sealed ?? []).map((s) => {
    const file = join(rec.runDir, "sealed", s.path);
    if (!existsSync(file)) throw new Error(`sealed file ${s.path} is missing from the Run folder`);
    const buf = readFileSync(file);
    if (createHash("sha256").update(buf).digest("hex") !== s.sha256) throw new Error(`sealed file ${s.path} does not match its recorded sha256`);
    return { path: s.path, sha256: s.sha256, content: buf.toString("utf8") };
  });
  const { id, title, body, source } = rec.task;
  return { runId: rec.runId, task: { id, title, body, source }, baseSha: baseOf(rec, repo), sealed };
}

/** Add merged Tasks with sealed tests to the suite file, keeping existing entries as they are. Returns one line per Task. */
export function benchInit(target: string, repo: string, suiteFile: string, home = defaultHome()): string[] {
  const entries: BenchEntry[] = existsSync(suiteFile) ? JSON.parse(readFileSync(suiteFile, "utf8")) : [];
  const known = new Set(entries.map((e) => e.runId));
  const lines: string[] = [];
  let added = 0;
  for (const rec of listTasks(target, home)) {
    if (!rec.merged || !rec.sealed?.length) continue;
    if (known.has(rec.runId)) {
      lines.push(`${rec.runId} kept`);
      continue;
    }
    try {
      entries.push(entryOf(rec, repo));
      known.add(rec.runId);
      added++;
      lines.push(`${rec.runId} added`);
    } catch (e) {
      lines.push(`${rec.runId} skipped: ${(e as Error).message}`);
    }
  }
  if (added > 0 || !existsSync(suiteFile)) writeFileSync(suiteFile, JSON.stringify(entries, null, 2));
  return lines;
}

export type Outcome = "pass" | "fail" | "error";
export type Replay = { runId: string; run: number; outcome: Outcome; repairRounds: number; turns: number; costUsd: number; minutes: number; reason?: string };
export type Results = { lightsout: string; model: string; config: string; runs: number; replays: Replay[] };

const isInfra = (reason: string) => /hit your .*limit/i.test(reason) || NETWORK_STOP.test(reason);

/** A clone holding only `sha`, fetched from the local repo without network. Not a worktree: no shared .git to read the merged fix from. */
export function cloneAt(repo: string, sha: string, dir: string): void {
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q"]);
  git(dir, ["fetch", "-q", "--depth", "1", repo, sha]);
  git(dir, ["checkout", "-q", "-b", "bench", "FETCH_HEAD"]);
}

/** `#93` for a Task from an issue, found in its source, id or title; else its id. */
const labelOf = (e: BenchEntry) => {
  const n = /^github:(\d+)$/.exec(e.task.source)?.[1] ?? /^#?(\d+)$/.exec(e.task.id)?.[1] ?? /(?:issue-?|#)(\d+)/i.exec(`${e.task.id} ${e.task.title}`)?.[1];
  if (n) return `#${n}`;
  // Suite entries whose Task carries no number: the Run id of an issue Task ends in the issue number.
  const tail = /^\d{12,}$/.test(e.runId) ? Number(e.runId.slice(-3)) : 0;
  return tail ? `#${tail}` : e.task.id || e.runId;
};

/** `pass`/`fail`/`error` for one replay, `p/n` over several. */
function summarize(rs: Replay[]): string {
  if (rs.length === 1) return rs[0].outcome;
  const real = rs.filter((r) => r.outcome !== "error");
  const errors = rs.length - real.length;
  return `${real.filter((r) => r.outcome === "pass").length}/${rs.length} passed${errors ? `, ${errors} error` : ""}`;
}

/** The newest results file of the target that is older than `stamp`. */
function previousResults(dir: string, stamp: string): Results | undefined {
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir).filter((f) => f.endsWith(".json") && f.slice(0, -5) < stamp).sort();
  const last = files.at(-1);
  return last ? (JSON.parse(readFileSync(join(dir, last), "utf8")) as Results) : undefined;
}

export type BenchOptions = {
  name: string;
  target: Target;
  /** The frozen suite from `bench --init`. */
  suiteFile: string;
  /** The Target's config file, hashed into the results. */
  configFile: string;
  /** The lightsout repo, for the commit stamp. */
  root: string;
  runs?: number;
  model?: string;
  home?: string;
  deps?: Deps;
  now?: Date;
  /** Waits between automatic retries of infrastructure stops. */
  sleep?: (ms: number) => void;
};

/** ADR 0017: replay every suite Task through the real pipeline, one at a time, and compare with the newest earlier bench. */
export function benchRun(o: BenchOptions): { lines: string[]; file: string; results: Results } {
  const home = o.home ?? defaultHome();
  const runs = o.runs ?? 1;
  const sleep = o.sleep ?? ((ms: number) => void ms); // a bench is run by hand: retry at once instead of waiting hours
  const entries: BenchEntry[] = JSON.parse(readFileSync(o.suiteFile, "utf8"));
  const stamp = (o.now ?? new Date()).toISOString().replace(/\D/g, "").slice(0, 17);
  const benchDir = join(home, "bench", o.name);
  const runRoot = join(benchDir, stamp);
  const model = o.model ?? o.target.model;
  const target: Target = { ...o.target, model };
  const replays: Replay[] = [];
  const outcomeLines: string[] = [];

  for (const entry of entries) {
    for (let n = 1; n <= runs; n++) {
      const id = runs > 1 ? `${entry.runId}-r${n}` : entry.runId;
      const runDir = join(runRoot, id);
      const clone = join(runRoot, `${id}-clone`);
      const started = Date.now();
      let slept = 0;
      const base: Replay = { runId: entry.runId, run: n, outcome: "error", repairRounds: 0, turns: 0, costUsd: 0, minutes: 0 };
      let rec: TaskRecord | undefined;
      try {
        cloneAt(o.target.path, entry.baseSha, clone);
        mkdirSync(runDir, { recursive: true });
        for (const s of entry.sealed) {
          const dest = join(runDir, "sealed", s.path);
          mkdirSync(dirname(dest), { recursive: true });
          writeFileSync(dest, s.content);
        }
        rec = {
          target: o.name, runId: id, task: entry.task, state: "intake", branch: "bench", worktree: clone, base: entry.baseSha, baseSha: entry.baseSha, runDir,
          costUsd: 0, history: [], bench: true, sealed: entry.sealed.map((s) => ({ path: s.path, sha256: s.sha256 })),
        };
        saveTask(rec, home);
        advance(rec, target, home, o.deps);
        for (let tries = 0; rec.state === "stopped" && isInfra(rec.reason ?? "") && tries < 5; tries++) {
          const ms = (/hit your .*limit/i.test(rec.reason!) ? 60 : 10) * 60_000;
          sleep(ms);
          slept += ms;
          retry(rec, target, home, o.deps);
          rec.autoRetries = tries + 1;
          advance(rec, target, home, o.deps);
        }
        const reason = rec.reason ?? "";
        base.outcome = rec.state === "done" ? "pass" : rec.state === "stopped" && isInfra(reason) ? "error" : "fail";
        if (rec.state !== "done") base.reason = reason || `ended in ${rec.state}`;
      } catch (e) {
        base.outcome = "error";
        base.reason = (e as Error).message.split("\n")[0];
      } finally {
        if (rec) Object.assign(base, { repairRounds: rec.repairRounds ?? 0, turns: rec.turns ?? 0, costUsd: rec.costUsd });
        base.minutes = Math.round(((Date.now() - started - slept) / 60_000) * 100) / 100;
        try { rmSync(clone, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the logs are what matter */ }
      }
      replays.push(base);
    }
  }

  const results: Results = {
    lightsout: git(o.root, ["rev-parse", "HEAD"]),
    model,
    config: createHash("sha256").update(readFileSync(o.configFile)).digest("hex"),
    runs,
    replays,
  };
  const prev = previousResults(benchDir, stamp);
  const prevOf = (runId: string) => prev?.replays.filter((r) => r.runId === runId) ?? [];
  const real = (rs: Replay[]) => rs.filter((r) => r.outcome !== "error");
  const counted: Replay[] = [];
  for (const entry of entries) {
    const rs = replays.filter((r) => r.runId === entry.runId);
    const was = prevOf(entry.runId);
    outcomeLines.push(`${labelOf(entry)} ${summarize(rs)}${prev ? (was.length ? ` (was ${summarize(was)})` : " (new)") : ""}`);
    if (!prev || (was.length && real(was).length)) counted.push(...real(rs));
  }
  const passes = counted.filter((r) => r.outcome === "pass").length;
  const sum = (f: (r: Replay) => number) => Math.round(counted.reduce((a, r) => a + f(r), 0) * 100) / 100;
  const lines = [...outcomeLines, `pass rate ${passes}/${counted.length}, cost $${sum((r) => r.costUsd)}, ${sum((r) => r.minutes)} minutes`];

  mkdirSync(benchDir, { recursive: true });
  const file = join(benchDir, `${stamp}.json`);
  writeFileSync(file, JSON.stringify(results, null, 2));
  return { lines, file, results };
}
