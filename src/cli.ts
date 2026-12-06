import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTarget } from "./config.ts";
import { advance, findReply, flushPings, resume, retry, start, watchRound } from "./run.ts";
import { loadTaskRecord, statusLines } from "./task.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

const [command, targetName, ...words] = process.argv.slice(2);
if (command === "status") {
  const lines = statusLines(targetName);
  console.log(lines.length ? lines.join("\n") : "no open Tasks");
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
  const target = loadTarget(join(root, "targets", `${targetName}.json`));
  const rec = loadTaskRecord(targetName, runId);
  const text = findReply(rec, target, reply);
  if (!text) {
    console.log(`${runId} is still waiting for a reply`);
    process.exit(0);
  }
  const record = advance(resume(rec, target, text), target);
  console.log(JSON.stringify(record, null, 2));
  await flushPings();
  process.exit(record.outcome === "failed" ? 1 : 0);
}
if (command === "retry") {
  const [runId] = words;
  if (!targetName || !runId) {
    console.error("usage: pnpm lightsout retry <target> <run id>");
    process.exit(2);
  }
  const target = loadTarget(join(root, "targets", `${targetName}.json`));
  let rec;
  try {
    rec = retry(loadTaskRecord(targetName, runId), target);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
  const record = advance(rec, target);
  console.log(JSON.stringify(record, null, 2));
  await flushPings();
  process.exit(record.outcome === "failed" ? 1 : 0);
}
if (command === "watch") {
  const i = words.indexOf("--every");
  const every = i >= 0 ? Number(words[i + 1]) : 5;
  if (!targetName || !(every > 0)) {
    console.error("usage: pnpm lightsout watch <target> [--every <minutes>] [--until-idle]");
    process.exit(2);
  }
  const target = loadTarget(join(root, "targets", `${targetName}.json`));
  // Ctrl+C quits at once while sleeping; mid-round it lets the current resume finish first.
  let stopped = false;
  let inRound = false;
  process.on("SIGINT", () => {
    if (!inRound) process.exit(0);
    stopped = true;
  });
  while (!stopped) {
    inRound = true;
    const round = watchRound(targetName, target);
    console.log(round.line);
    inRound = false;
    if (words.includes("--until-idle") && round.idle) break;
    if (!stopped) await new Promise((r) => setTimeout(r, every * 60_000));
  }
  await flushPings();
  process.exit(0);
}
if (command !== "run" || !targetName || words.length === 0) {
  console.error('usage: pnpm lightsout run <target> "<task text>" [--plan | --no-plan]\n       pnpm lightsout resume <target> <run id> [--reply "<text>"]\n       pnpm lightsout retry <target> <run id>\n       pnpm lightsout watch <target> [--every <minutes>] [--until-idle]\n       pnpm lightsout status [<target>]');
  process.exit(2);
}

const target = loadTarget(join(root, "targets", `${targetName}.json`));
const task = words.filter((w) => w !== "--no-plan" && w !== "--plan");
const rec = start(targetName, target, task.join(" "));
if (words.includes("--plan")) rec.plan = true;
if (words.includes("--no-plan")) rec.plan = false;
const record = advance(rec, target);
console.log(JSON.stringify(record, null, 2));
await flushPings();
process.exit(record.outcome === "failed" ? 1 : 0);
