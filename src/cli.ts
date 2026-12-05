import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTarget } from "./config.ts";
import { advance, start } from "./run.ts";
import { statusLines } from "./task.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

const [command, targetName, ...words] = process.argv.slice(2);
if (command === "status") {
  const lines = statusLines(targetName);
  console.log(lines.length ? lines.join("\n") : "no open Tasks");
  process.exit(0);
}
if (command !== "run" || !targetName || words.length === 0) {
  console.error('usage: pnpm lightsout run <target> "<task text>"\n       pnpm lightsout status [<target>]');
  process.exit(2);
}

const target = loadTarget(join(root, "targets", `${targetName}.json`));
const record = advance(start(targetName, target, words.join(" ")), target);
console.log(JSON.stringify(record, null, 2));
process.exit(record.outcome === "failed" ? 1 : 0);
