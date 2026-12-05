import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTarget } from "./config.ts";
import { run } from "./run.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

const [command, targetName, ...words] = process.argv.slice(2);
if (command !== "run" || !targetName || words.length === 0) {
  console.error('usage: pnpm lightsout run <target> "<task text>"');
  process.exit(2);
}

const target = loadTarget(join(root, "targets", `${targetName}.json`));
const record = run(targetName, target, words.join(" "));
console.log(JSON.stringify(record, null, 2));
process.exit(record.outcome === "failed" ? 1 : 0);
