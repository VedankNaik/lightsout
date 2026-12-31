import { spawnSync } from "node:child_process";
import type { AgentRun } from "./agent.ts";
import { tidyFiles } from "./tidy.ts";
import { agentEnv } from "./git.ts";

/** Runs shell commands in cwd, stopping at the first failure. `status` is the exit code of the failing (or last) command; null when it was killed or never started. */
const WATCHDOG_TIMEOUT_STATUS = 197;
const WATCHDOG = `
const { spawn, spawnSync } = require("node:child_process");
const win = process.platform === "win32";
const c = spawn(process.env.LIGHTSOUT_CMD, { shell: true, stdio: "inherit", detached: !win });
let late = false;
const kill = () => { if (win) spawnSync("taskkill", ["/pid", String(c.pid), "/T", "/F"]); else { try { process.kill(-c.pid, "SIGKILL"); } catch {} } };
const t = setTimeout(() => { late = true; kill(); process.exit(${197}); }, Number(process.env.LIGHTSOUT_MS));
c.on("error", () => process.exit(1));
c.on("exit", (code, sig) => { clearTimeout(t); process.exit(code === null ? (sig ? 1 : 0) : code); });
`;

/** The stop reason for a command that hit its time limit; a timeout is not a test failure. */
export const timeoutReason = (what: string, command: string, timeoutMs: number) => `${what} command timed out after ${Math.round((timeoutMs / 60_000) * 100) / 100} minutes and was killed: ${command}`;

export function runCommands(cwd: string, commands: string[], opts: { env?: NodeJS.ProcessEnv; timeoutMs?: number } = {}): { ok: boolean; output: string; status: number | null; timedOut?: string } {
  let output = "";
  let status: number | null = 0;
  for (const command of commands) {
    const env = opts.env ? { ...agentEnv, ...opts.env } : agentEnv;
    // With a time limit the command runs under a watchdog that kills the whole process tree, not just the shell:
    // a hung grandchild would otherwise keep holding the working folder (EPERM on Windows when it is removed).
    const r = opts.timeoutMs === undefined
      ? spawnSync(command, { cwd, shell: true, encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024 })
      : spawnSync(process.execPath, ["-e", WATCHDOG], { cwd, encoding: "utf8", env: { ...env, LIGHTSOUT_CMD: command, LIGHTSOUT_MS: String(Math.max(1, Math.ceil(opts.timeoutMs))) }, maxBuffer: 64 * 1024 * 1024, timeout: Math.max(1, opts.timeoutMs) + 10_000 });
    const timedOut = opts.timeoutMs !== undefined && (r.status === WATCHDOG_TIMEOUT_STATUS || (r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT");
    if (timedOut) (r as { error?: Error }).error = new Error("timed out");
    output += `$ ${command}\n${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `${r.error.message}\n` : ""}`;
    status = r.error ? null : r.status;
    if (r.status !== 0) return { ok: false, output, status, ...(timedOut ? { timedOut: command } : {}) };
  }
  return { ok: true, output, status };
}

const repairPrompt = (output: string) => `lightsout ran the Gate after you finished and it failed. Fix the code so it passes, commit, and end with the same JSON result as before.

${output.slice(-20_000)}`;

/**
 * Runs the Gate itself; the agent's claim that tests pass never counts. On failure, resumes the agent
 * session with the failing output, up to `rounds` times. `repair` is the agent runner (runAgent in a Run).
 */
export function gateWithRepairs(o: {
  cwd: string;
  /** Ref the Run started from; files changed since it are stripped of a leading BOM before each Gate. */
  base: string;
  gate: string[];
  /** Time limit for each Gate command; a command that hits it stops the Gate without a repair round. */
  timeoutMs?: number;
  rounds: number;
  sessionId?: string;
  repair: (prompt: string, sessionId: string) => AgentRun;
}): { ok: boolean; output: string; reason: string } {
  let sessionId = o.sessionId;
  tidyFiles(o.cwd, o.base);
  const runGate = () => runCommands(o.cwd, o.gate, { timeoutMs: o.timeoutMs });
  const timedOut = (g: ReturnType<typeof runCommands>) => g.timedOut !== undefined ? { ...g, reason: timeoutReason("Gate", g.timedOut, o.timeoutMs!) } : undefined;
  let g = runGate();
  if (timedOut(g)) return timedOut(g)!;
  for (let round = 1; !g.ok && round <= o.rounds; round++) {
    if (!sessionId) return { ...g, reason: "Gate failed and the agent has no session to resume" };
    const a = o.repair(repairPrompt(g.output), sessionId);
    if (!a.ok) return { ...g, reason: `repair round ${round}: ${a.reason}` };
    sessionId = a.sessionId ?? sessionId;
    tidyFiles(o.cwd, o.base);
    g = runGate();
    if (timedOut(g)) return timedOut(g)!;
  }
  return { ...g, reason: g.ok ? "" : "Gate still failing after the repair rounds" };
}
