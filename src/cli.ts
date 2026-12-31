import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { benchInit, benchRun } from "./bench.ts";
import { loadRunnableTarget, loadTarget } from "./config.ts";
import { initTarget } from "./init.ts";
import { outcomeLines } from "./report.ts";
import { scheduleArgs, unscheduleArgs } from "./schedule.ts";
import { advance, canMoveOn, findReply, flushPings, resume, retry, shouldStopWatching, start, startedReport, watchRound } from "./run.ts";
import { defaultHome, listTasks, loadTaskRecord, markWrong, saveTask, statusLines } from "./task.ts";
import { LockedError, withTargetLock } from "./lock.ts";
import { resumePickup } from "./after-merge.ts";
import { activityFile, appendActivity } from "./activity.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

const [command, targetName, ...words] = process.argv.slice(2);
// Holds the Target's lock for one command; a second command fails at once and says who holds it.
function locked<T>(fn: () => T): T {
  try {
    return withTargetLock(targetName!, defaultHome(), fn);
  } catch (e) {
    if (!(e instanceof LockedError)) throw e;
    console.error(e.message);
    process.exit(1);
  }
}
// A crash goes to the Target's feed as one line: a scheduled round runs in a console nobody sees.
process.on("uncaughtException", (e) => {
  if (targetName) appendActivity(defaultHome(), targetName, `${command} crashed: ${(e.stack ?? String(e)).split("\n").slice(0, 3).map((l) => l.trim()).join(" | ")}`);
  console.error(e);
  process.exit(1);
});
if (command === "status") {
  const lines = statusLines(targetName);
  console.log(lines.length ? lines.join("\n") : "no open Tasks");
  process.exit(0);
}
if (command === "report") {
  const i = words.indexOf("--days");
  const days = i >= 0 ? Number(words[i + 1]) : 30;
  if (!targetName || !(days > 0)) {
    console.error("usage: pnpm lightsout report <target> [--days <n>]  (a revert is a `git revert` commit on the base; a hand-written fix PR doesn't count)");
    process.exit(2);
  }
  console.log(outcomeLines(targetName, loadTarget(join(root, "targets", `${targetName}.json`)), defaultHome(), Date.now(), days).join("\n"));
  process.exit(0);
}
if (command === "mark") {
  const [runId, verdict] = words;
  if (!targetName || !runId || verdict !== "wrong") {
    console.error("usage: pnpm lightsout mark <target> <run id> wrong  (a stopped or held Task that should not have been rejected)");
    process.exit(2);
  }
  try {
    const rec = loadTaskRecord(targetName, runId);
    markWrong(rec);
    saveTask(rec);
    console.log(`${runId} marked as wrongly rejected`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
  process.exit(0);
}
if (command === "follow") {
  // The status, the feed's last lines, then every new Activity as it is written, until Ctrl+C. Polls the files: fs.watch misses appends on some drives.
  const home = defaultHome();
  const lines = statusLines(targetName);
  console.log(`${lines.length ? lines.join("\n") : "no open Tasks"}\n---`);
  const feeds = () => (existsSync(home) ? readdirSync(home) : []).map((f) => f.match(/^activity-(.+)\.log$/)?.[1]).filter((t): t is string => !!t && !t.endsWith(".1") && (!targetName || t === targetName));
  const offsets = new Map<string, number>();
  const show = (t: string, text: string) => text.split("\n").filter(Boolean).forEach((l) => console.log(targetName ? l : `${t} | ${l}`));
  for (const t of feeds()) {
    const text = readFileSync(activityFile(home, t), "utf8");
    show(t, text.split("\n").slice(-21).join("\n"));
    offsets.set(t, Buffer.byteLength(text));
  }
  setInterval(() => {
    for (const t of feeds()) {
      const file = activityFile(home, t);
      const size = statSync(file).size;
      let from = offsets.get(t) ?? 0;
      if (size < from) from = 0; // rolled over to .1.log
      if (size === from) continue;
      const buf = Buffer.alloc(size - from);
      const fd = openSync(file, "r");
      readSync(fd, buf, 0, buf.length, from);
      closeSync(fd);
      // Only whole lines; a line still being written is read next time.
      const text = buf.toString("utf8");
      const end = text.lastIndexOf("\n") + 1;
      show(t, text.slice(0, end));
      offsets.set(t, from + Buffer.byteLength(text.slice(0, end)));
    }
  }, 1000);
  await new Promise(() => {}); // runs until Ctrl+C
}
if (command === "resume-pickup") {
  if (!targetName) {
    console.error("usage: pnpm lightsout resume-pickup <target>");
    process.exit(2);
  }
  console.log(resumePickup(defaultHome(), targetName) ? `pickup resumed for ${targetName}` : `pickup was not paused for ${targetName}`);
  process.exit(0);
}
if (command === "init") {
  const [path] = words;
  if (!targetName || !path) {
    console.error("usage: pnpm lightsout init <target> <path>");
    process.exit(2);
  }
  try {
    const { file, text } = initTarget(targetName, path, join(root, "targets"));
    console.log(`${text}\nWrote ${file}. Fill in "instructions" and, for auto-merge, "sealed".${JSON.parse(text).gate.length === 0 ? ` "gate" is empty: add at least one command before a run: run, resume, retry, watch and bench refuse a Target without one.` : ""}`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
  process.exit(0);
}
if (command === "bench") {
  // `bench --init <target>`: the flag lands in `targetName`, the Target name in `words`.
  const isInit = targetName === "--init" || words[0] === "--init";
  const name = targetName === "--init" ? words[0] : words[0] === "--init" ? words[1] : targetName;
  if (!name || name.startsWith("--")) {
    console.error("usage: pnpm lightsout bench <target> [--runs <k>] [--model <id>] [--resume] [--baseline]\n       pnpm lightsout bench --init <target>");
    process.exit(2);
  }
  if (!isInit) {
    const flag = (f: string) => {
      const i = words.indexOf(f);
      return i >= 0 ? words[i + 1] : undefined;
    };
    const runs = flag("--runs") === undefined ? 1 : Number(flag("--runs"));
    if (!Number.isInteger(runs) || runs < 1 || (words.includes("--model") && !flag("--model"))) {
      console.error("usage: pnpm lightsout bench <target> [--runs <k>] [--model <id>]");
      process.exit(2);
    }
    try {
      const configFile = join(root, "targets", `${name}.json`);
      const suiteFile = join(root, "targets", `${name}.bench.json`);
      const target = loadRunnableTarget(configFile);
      if (!existsSync(suiteFile)) throw new Error(`no suite at ${suiteFile}; run: pnpm lightsout bench --init ${name}`);
      const { lines, file } = benchRun({ name, target, suiteFile, configFile, root, runs, model: flag("--model"), resume: words.includes("--resume"), baseline: words.includes("--baseline") });
      console.log(`${lines.join("\n")}\nWrote ${file}`);
    } catch (e) {
      console.error((e as Error).message);
      process.exit(1);
    }
    process.exit(0);
  }
  // `bench` takes its flag first, so the target is not in targetName.
  try {
    const target = loadTarget(join(root, "targets", `${name}.json`));
    const lines = benchInit(name, target.path, join(root, "targets", `${name}.bench.json`));
    console.log(lines.length ? lines.join("\n") : "no merged Tasks with sealed tests");
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
  process.exit(0);
}
if (command === "resume") {
  const [runId, ...rest] = words;
  const i = rest.indexOf("--reply");
  const reply = i >= 0 ? rest[i + 1] : undefined;
  if (!targetName || !runId || (i >= 0 && reply === undefined)) {
    console.error('usage: pnpm lightsout resume <target> <run id> [--reply "<text>"]');
    process.exit(2);
  }
  const target = loadRunnableTarget(join(root, "targets", `${targetName}.json`));
  const rec = loadTaskRecord(targetName, runId);
  const text = findReply(rec, target, reply);
  if (!text) {
    console.log(`${runId} is still waiting for a reply`);
    process.exit(0);
  }
  const record = locked(() => advance(resume(rec, target, text), target));
  console.log(JSON.stringify(record, null, 2));
  await flushPings();
  process.exit(record.outcome === "failed" ? 1 : 0);
}
if (command === "schedule" || command === "unschedule") {
  const i = words.indexOf("--every");
  const every = i >= 0 ? Number(words[i + 1]) : 5;
  if (!targetName || !(every > 0)) {
    console.error("usage: pnpm lightsout schedule <target> [--every <minutes>]\n       pnpm lightsout unschedule <target>");
    process.exit(2);
  }
  let args = unscheduleArgs(targetName);
  if (command === "schedule") {
    loadTarget(join(root, "targets", `${targetName}.json`)); // fail on an unknown Target before registering
    mkdirSync(join(homedir(), ".lightsout"), { recursive: true });
    args = scheduleArgs(targetName, every, fileURLToPath(import.meta.url));
  }
  const r = spawnSync("schtasks", args, { stdio: "inherit" });
  process.exit(r.status ?? 1);
}
if (command === "retry") {
  const [runId] = words;
  if (!targetName || !runId) {
    console.error("usage: pnpm lightsout retry <target> <run id>");
    process.exit(2);
  }
  const target = loadRunnableTarget(join(root, "targets", `${targetName}.json`));
  const record = locked(() => {
    try {
      return advance(retry(loadTaskRecord(targetName, runId), target), target);
    } catch (e) {
      if (!/^Task .* (is not stopped|cannot retry)/.test((e as Error).message)) throw e;
      console.error((e as Error).message);
      process.exit(1);
    }
  });
  console.log(JSON.stringify(record, null, 2));
  await flushPings();
  process.exit(record.outcome === "failed" ? 1 : 0);
}
if (command === "watch") {
  const i = words.indexOf("--every");
  const every = i >= 0 ? Number(words[i + 1]) : 5;
  const mi = words.indexOf("--max");
  const max = mi >= 0 ? (/^\d+$/.test(words[mi + 1] ?? "") ? Number(words[mi + 1]) : NaN) : Infinity;
  if (!targetName || !(every > 0) || !(max >= 1)) {
    console.error("usage: pnpm lightsout watch <target> [--every <minutes>] [--until-idle | --once] [--max <n>]");
    process.exit(2);
  }
  const target = loadRunnableTarget(join(root, "targets", `${targetName}.json`));
  // Ctrl+C quits at once while sleeping; mid-round it lets the current resume finish first.
  let stopped = false;
  let inRound = false;
  let idleRounds = 0;
  const started: string[] = [];
  process.on("SIGINT", () => {
    if (!inRound) process.exit(0);
    stopped = true;
  });
  while (!stopped) {
    inRound = true;
    console.log(`[${new Date().toTimeString().slice(0, 8)}] round start`);
    let round;
    try {
      round = watchRound(targetName, target, undefined, undefined, undefined, max - started.length);
    } catch (e) {
      if (!(e instanceof LockedError)) throw e;
      console.error(e.message);
      process.exit(1);
    }
    started.push(...round.started);
    console.log(round.line);
    inRound = false;
    idleRounds = round.idle ? idleRounds + 1 : 0;
    if (words.includes("--once")) break;
    if (max !== Infinity && started.length > 0) {
      const recs = listTasks(targetName, join(homedir(), ".lightsout"));
      if (!started.some((id) => { const r = recs.find((x) => x.runId === id); return r && canMoveOn(r); })) break;
    }
    if (words.includes("--until-idle") && shouldStopWatching(idleRounds)) break;
    if (!stopped) await new Promise((r) => setTimeout(r, every * 60_000));
  }
  if (max !== Infinity) {
    console.log(`started ${started.length} of at most ${max}:`);
    for (const l of startedReport(targetName, started)) console.log(`  ${l}`);
  }
  await flushPings();
  process.exit(0);
}
if (command !== "run" || !targetName || words.length === 0) {
  console.error(
    [
      'usage: pnpm lightsout run <target> "<task text>" [--plan | --no-plan]',
      '       pnpm lightsout resume <target> <run id> [--reply "<text>"]',
      "       pnpm lightsout retry <target> <run id>",
      "       pnpm lightsout watch <target> [--every <minutes>] [--until-idle | --once] [--max <n>]",
      "       pnpm lightsout resume-pickup <target>",
      "       pnpm lightsout schedule <target> [--every <minutes>]",
      "       pnpm lightsout unschedule <target>",
      "       pnpm lightsout status [<target>]",
      "       pnpm lightsout follow [<target>]",
      "       pnpm lightsout report <target> [--days <n>]  (reverts = `git revert` commits only; a hand-written fix PR doesn't count)",
      "       pnpm lightsout mark <target> <run id> wrong",
      "       pnpm lightsout init <target> <path>",
      "       pnpm lightsout bench --init <target>",
      "       pnpm lightsout bench <target> [--runs <k>] [--model <id>] [--baseline]",
    ].join("\n"),
  );
  process.exit(2);
}

const target = loadRunnableTarget(join(root, "targets", `${targetName}.json`));
const task = words.filter((w) => w !== "--no-plan" && w !== "--plan");
const record = locked(() => {
  const rec = start(targetName, target, task.join(" "));
  if (words.includes("--plan")) rec.plan = true;
  if (words.includes("--no-plan")) rec.plan = false;
  return advance(rec, target);
});
console.log(JSON.stringify(record, null, 2));
await flushPings();
process.exit(record.outcome === "failed" ? 1 : 0);
