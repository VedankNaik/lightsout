import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { killCommand, TIMEOUT_EXIT } from "./agent-runner.ts";

const runner = fileURLToPath(new URL("./agent-runner.ts", import.meta.url));

test("killCommand kills the tree per platform", () => {
  expect(killCommand("win32", 42)).toEqual({ command: "taskkill", args: ["/T", "/F", "/PID", "42"] });
  expect(killCommand("linux", 42)).toEqual({ signalGroup: -42 });
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("the wrapper kills a timed-out agent's children and exits 124", () => {
  const dir = mkdtempSync(join(tmpdir(), "runner-"));
  const pidFile = join(dir, "pid");
  const fake = join(dir, "claude.js");
  // Fake claude: starts a long-running child, records its pid, then sleeps.
  writeFileSync(
    fake,
    `const { spawn } = require("node:child_process");
const c = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
require("node:fs").writeFileSync(process.argv[2], String(c.pid));
setTimeout(() => {}, 60000);`,
  );
  const r = spawnSync(process.execPath, [runner, "1500", process.execPath, fake, pidFile], { encoding: "utf8", timeout: 20_000 });
  expect(r.status).toBe(TIMEOUT_EXIT);
  expect(existsSync(pidFile)).toBe(true);
  expect(alive(Number(readFileSync(pidFile, "utf8")))).toBe(false);
});

test("the wrapper passes stdin and stdout through and exits with the agent's code", () => {
  const r = spawnSync(process.execPath, [runner, "20000", process.execPath, "-e", "process.stdin.pipe(process.stdout); process.stdin.on('end', () => process.exit(3))"], { input: "hi", encoding: "utf8" });
  expect(r.stdout).toBe("hi");
  expect(r.status).toBe(3);
});
