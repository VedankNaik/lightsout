import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stageSettings, type Target } from "./config.ts";
import { git } from "./git.ts";
import { runAgent } from "./agent.ts";
import { freshCheck } from "./fresh.ts";
import { gateWithRepairs, runCommands } from "./gate.ts";
import { advance, NETWORK_STOP, retry, SEALED_COMMIT, sealedCommand, type Deps } from "./run.ts";
import { stripSealMarker } from "./sealmark.ts";
import { defaultHome, listTasks, saveTask, type TaskRecord } from "./task.ts";

export type BenchEntry = {
  runId: string;
  task: { id: string; title: string; body: string; source: string };
  baseSha: string;
  sealed: { path: string; sha256: string; content: string }[];
};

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
  if (!branch.slice(0, branch.indexOf(fork)).some((c) => git(repo, ["log", "-1", "--format=%s", c]) === SEALED_COMMIT)) {
    throw new Error(`no "${SEALED_COMMIT}" commit on the branch of ${rec.head}`);
  }
  return fork;
}

function entryOf(rec: TaskRecord, repo: string): BenchEntry {
  const sealed = (rec.sealed ?? []).map((s) => {
    const file = join(rec.runDir, "sealed", s.path);
    if (!existsSync(file)) throw new Error(`sealed file ${s.path} is missing from the Run folder`);
    const buf = stripSealMarker(readFileSync(file));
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
export type Results = { lightsout: string; model: string; config: string; runs: number; finished?: boolean; replays: Replay[]; /** Present when the bench also ran the plain Claude Code baseline. */ baseline?: Replay[] };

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
  return n ? `#${n}` : e.task.id || e.runId;
};

/** `pass`/`fail`/`error` for one replay, `p/n` over several. */
function summarize(rs: Replay[]): string {
  if (rs.length === 1) return rs[0].outcome;
  const real = rs.filter((r) => r.outcome !== "error");
  const errors = rs.length - real.length;
  return `${real.filter((r) => r.outcome === "pass").length}/${rs.length} passed${errors ? `, ${errors} error` : ""}`;
}

/** Results files of the target, oldest first; a file that cannot be read is skipped. */
function resultFiles(dir: string): { stamp: string; results: Results }[] {
  if (!existsSync(dir)) return [];
  const out: { stamp: string; results: Results }[] = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    try {
      out.push({ stamp: f.slice(0, -5), results: JSON.parse(readFileSync(join(dir, f), "utf8")) as Results });
    } catch { /* not a results file */ }
  }
  return out;
}

/** The newest finished results file of the target that is older than `stamp`. Files from before `finished` existed count as finished. */
function previousResults(dir: string, stamp: string): Results | undefined {
  return resultFiles(dir).filter((f) => f.stamp < stamp && f.results.finished !== false).at(-1)?.results;
}

/** The newest results file with `finished: false`. */
function unfinishedResults(dir: string): { stamp: string; results: Results } | undefined {
  return resultFiles(dir).filter((f) => f.results.finished === false).at(-1);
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
  /** Continue the newest unfinished results file instead of starting a new one. */
  resume?: boolean;
  /** Also give each Task to one plain Claude Code call (same model and budget; no sealed tests feedback, repair rounds or reviews) and report both. */
  baseline?: boolean;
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
  const benchDir = join(home, "bench", o.name);
  const model = o.model ?? o.target.model;
  // --model compares one model across the pipeline, so it replaces any per-stage model too.
  const stages = o.model && o.target.stages ? Object.fromEntries(Object.entries(o.target.stages).map(([k, v]) => [k, { ...v, model: undefined }])) : o.target.stages;
  // A replay must behave as the person's own shell would, so its results compare with their builds: it passes every variable on.
  const target: Target = { ...o.target, model, stages, passEnv: [...(o.target.passEnv ?? []), ...Object.keys(process.env)] };
  const outcomeLines: string[] = [];
  const results: Results = {
    lightsout: git(o.root, ["rev-parse", "HEAD"]),
    model,
    config: createHash("sha256").update(readFileSync(o.configFile)).digest("hex"),
    runs,
    finished: false,
    replays: [],
    ...(o.baseline ? { baseline: [] } : {}),
  };
  let stamp = (o.now ?? new Date()).toISOString().replace(/\D/g, "").slice(0, 17);
  if (o.resume) {
    const found = unfinishedResults(benchDir);
    if (!found) throw new Error(`no unfinished bench to resume for ${o.name}`);
    const differs = (["lightsout", "model", "config"] as const).filter((k) => found.results[k] !== results[k]);
    if (found.results.runs !== runs) differs.push("runs" as never);
    if (!!found.results.baseline !== !!o.baseline) differs.push("baseline" as never);
    if (differs.length) {
      throw new Error(`cannot resume ${found.stamp}.json: ${differs.join(", ")} differ from the stamps in the file, so the results would mix two configurations`);
    }
    stamp = found.stamp;
    // Keep finished replays; errors are rerun.
    results.replays = found.results.replays.filter((r) => r.outcome !== "error");
    if (o.baseline) results.baseline = (found.results.baseline ?? []).filter((r) => r.outcome !== "error");
  }
  const runRoot = join(benchDir, stamp);
  const file = join(benchDir, `${stamp}.json`);
  const replays = results.replays;
  const save = () => {
    mkdirSync(benchDir, { recursive: true });
    writeFileSync(file, JSON.stringify(results, null, 2));
  };
  save();

  for (const entry of entries) {
    for (let n = 1; n <= runs; n++) {
      if (replays.some((r) => r.runId === entry.runId && r.run === n)) continue;
      const id = runs > 1 ? `${entry.runId}-r${n}` : entry.runId;
      const runDir = join(runRoot, id);
      const clone = join(runRoot, `${id}-clone`);
      const started = Date.now();
      let slept = 0;
      const base: Replay = { runId: entry.runId, run: n, outcome: "error", repairRounds: 0, turns: 0, costUsd: 0, minutes: 0 };
      let rec: TaskRecord | undefined;
      try {
        rmSync(clone, { recursive: true, force: true, maxRetries: 3 }); // left by a killed attempt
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
      save();
    }
  }

  if (results.baseline) {
    const done = results.baseline;
    for (const entry of entries) {
      for (let n = 1; n <= runs; n++) {
        if (done.some((r) => r.runId === entry.runId && r.run === n)) continue;
        const id = runs > 1 ? `${entry.runId}-r${n}` : entry.runId;
        done.push(baselineReplay({ entry, n, clone: join(runRoot, `${id}-baseline-clone`), target, deps: o.deps, sleep }));
        save();
      }
    }
  }
  results.finished = true;
  save();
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
  if (results.baseline) lines.push(...baselineReport(entries, results.baseline, runs));

  return { lines, file, results };
}

/** The baseline prompt: the Task and the Target's instructions, nothing about sealed tests, repairs or reviews. */
const baselinePrompt = (task: string, instructions: string) => `You are working unattended on one Task in this repository. Nobody will answer questions.

## Task

${task}
${instructions ? `\n## Project instructions\n\n${instructions}\n` : ""}
Commit your work. Never push.
`;

/**
 * One plain Claude Code call on the Task, with the Target's model and the Task's whole budget, turns and time. No sealed
 * tests, no repair rounds, no reviews. Then scored like a replay: the Gate, the sealed tests and the private check in a
 * fresh checkout of the committed result.
 */
function baselineReplay(o: { entry: BenchEntry; n: number; clone: string; target: Target; deps: Deps | undefined; sleep: (ms: number) => void }): Replay {
  const { entry, n, clone, target } = o;
  const started = Date.now();
  let slept = 0;
  const out: Replay = { runId: entry.runId, run: n, outcome: "error", repairRounds: 0, turns: 0, costUsd: 0, minutes: 0 };
  try {
    rmSync(clone, { recursive: true, force: true, maxRetries: 3 }); // left by a killed attempt
    cloneAt(target.path, entry.baseSha, clone);
    const setup = runCommands(clone, target.setup, { passEnv: target.passEnv });
    if (!setup.ok) {
      out.outcome = "fail";
      out.reason = "setup failed";
      return out;
    }
    const agent = o.deps?.agent ?? runAgent;
    const issue = /^github:(\d+)$/.exec(entry.task.source)?.[1] ?? "";
    const prompt = baselinePrompt(entry.task.body, target.instructions.replaceAll("{issue}", issue));
    let left = target.caps.maxBudgetUsd;
    let a = { ok: false, reason: "" };
    for (let tries = 0; ; tries++) {
      const r = agent({ cwd: clone, prompt, maxTurns: target.caps.maxTurns, maxBudgetUsd: left, timeoutMs: target.caps.wallMinutes * 60_000, ...stageSettings(target, "build") });
      out.costUsd += r.costUsd;
      out.turns += r.turns ?? 0;
      left -= r.costUsd;
      a = r;
      if (r.ok || !isInfra(r.reason) || left <= 0 || tries >= 5) break;
      const ms = (/hit your .*limit/i.test(r.reason) ? 60 : 10) * 60_000;
      o.sleep(ms);
      slept += ms;
    }
    out.costUsd = Math.round(out.costUsd * 1e6) / 1e6;
    if (!a.ok) {
      out.outcome = isInfra(a.reason) ? "error" : "fail";
      out.reason = a.reason;
      return out;
    }
    if (git(clone, ["status", "--porcelain"])) {
      git(clone, ["add", "-A"]);
      git(clone, ["commit", "-q", "-m", "chore: commit what the agent left uncommitted"]);
    }
    // The baseline never saw the sealed tests; they are put in only to score. A file of its own at that path is overwritten.
    const files = target.sealed ? entry.sealed : [];
    for (const f of files) {
      mkdirSync(dirname(join(clone, f.path)), { recursive: true });
      writeFileSync(join(clone, f.path), f.content);
    }
    if (files.length) {
      git(clone, ["add", "-f", "--", ...files.map((f) => f.path)]);
      git(clone, ["commit", "-q", "-m", SEALED_COMMIT]);
    }
    // The Gate the pipeline uses, with no repair rounds.
    const gate = (o.deps?.gate ?? gateWithRepairs)({ cwd: clone, base: entry.baseSha, gate: target.gate, passEnv: target.passEnv, rounds: 0, repair: () => { throw new Error("no repair rounds in the baseline"); } });
    if (!gate.ok) {
      out.outcome = "fail";
      out.reason = gate.reason || "the Gate failed";
      return out;
    }
    const sealed = files.length ? { command: sealedCommand(target.sealed!.run, files.map((f) => f.path)), files } : undefined;
    const checked = freshCheck({
      worktree: clone, passEnv: target.passEnv, setup: target.setup, gate: target.gate, sealed,
      privateCheck: target.privateCheck ? { command: target.privateCheck, base: entry.baseSha, sealedRun: sealed?.command ?? "" } : undefined,
    });
    out.outcome = checked.ok ? "pass" : "fail";
    if (!checked.ok) out.reason = "the Gate, sealed tests or private check failed in a fresh checkout";
  } catch (e) {
    out.outcome = "error";
    out.reason = (e as Error).message.split("\n")[0];
  } finally {
    out.minutes = Math.round(((Date.now() - started - slept) / 60_000) * 100) / 100;
    try { rmSync(clone, { recursive: true, force: true, maxRetries: 3 }); } catch { /* nothing to keep */ }
  }
  return out;
}

/**
 * The plain Claude Code numbers, added under the usual lines: one line per Task, then the totals over every run that
 * gave a real answer (an infrastructure error is left out), with how many runs that is.
 */
function baselineReport(entries: BenchEntry[], base: Replay[], runs: number): string[] {
  const lines: string[] = [];
  for (const e of entries) {
    const b = base.filter((r) => r.runId === e.runId);
    lines.push(`${labelOf(e)} plain ${b.length ? summarize(b) : "-"}`);
  }
  const real = base.filter((r) => r.outcome !== "error");
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const sum = (f: (r: Replay) => number) => r2(real.reduce((a, r) => a + f(r), 0));
  lines.push(`baseline: pass rate ${real.filter((r) => r.outcome === "pass").length}/${real.length}, cost $${sum((r) => r.costUsd)}, ${sum((r) => r.minutes)} minutes, ${runs} run${runs === 1 ? "" : "s"} per Task`);
  lines.push(`runs: ${runs} per Task, ${entries.length} Task${entries.length === 1 ? "" : "s"}; one plain Claude Code call per run (same model and budget, no sealed tests feedback, repair rounds or reviews)`);
  lines.push("Note: the suite holds only Tasks lightsout already merged, which favours lightsout.");
  return lines;
}
