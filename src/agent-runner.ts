import { spawn, spawnSync } from "node:child_process";

/** Exit code when the wall-clock timer fired. */
export const TIMEOUT_EXIT = 124;

/** The command that kills a process and everything it started. */
export function killCommand(platform: string, pid: number): { command: string; args: string[] } | { signalGroup: number } {
  return platform === "win32" ? { command: "taskkill", args: ["/T", "/F", "/PID", String(pid)] } : { signalGroup: -pid };
}

function killTree(pid: number): void {
  const k = killCommand(process.platform, pid);
  if ("signalGroup" in k) {
    try {
      process.kill(k.signalGroup, "SIGKILL");
    } catch {} // group already gone
  } else spawnSync(k.command, k.args, { stdio: "ignore" });
}

/** Usage: node agent-runner.ts <timeoutMs> <command> [args...]. Runs the command with stdio passed through. */
if (import.meta.main) {
  const [ms, command, ...args] = process.argv.slice(2);
  // detached makes the child a process group leader, so process.kill(-pid) reaches its descendants.
  const child = spawn(command, args, { stdio: "inherit", detached: process.platform !== "win32" });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    if (child.pid) killTree(child.pid);
  }, Number(ms));
  child.on("error", (e) => {
    console.error(e.message);
    process.exit(127);
  });
  child.on("close", (code) => {
    clearTimeout(timer);
    process.exit(timedOut ? TIMEOUT_EXIT : (code ?? 1));
  });
}
