import { spawnSync } from "node:child_process";
import type { AgentRun } from "./agent.ts";
import { tidyFiles } from "./tidy.ts";
import { agentEnv } from "./git.ts";

/** Runs shell commands in cwd, stopping at the first failure. `status` is the exit code of the failing (or last) command; null when it was killed or never started. */
export function runCommands(cwd: string, commands: string[], opts: { env?: NodeJS.ProcessEnv; timeoutMs?: number } = {}): { ok: boolean; output: string; status: number | null } {
  let output = "";
  let status: number | null = 0;
  for (const command of commands) {
    const r = spawnSync(command, { cwd, shell: true, encoding: "utf8", env: opts.env ? { ...agentEnv, ...opts.env } : agentEnv, maxBuffer: 64 * 1024 * 1024, timeout: opts.timeoutMs });
    output += `$ ${command}\n${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `${r.error.message}\n` : ""}`;
    status = r.error ? null : r.status;
    if (r.status !== 0) return { ok: false, output, status };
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
  rounds: number;
  sessionId?: string;
  repair: (prompt: string, sessionId: string) => AgentRun;
}): { ok: boolean; output: string; costUsd: number; reason: string } {
  let sessionId = o.sessionId;
  let costUsd = 0;
  tidyFiles(o.cwd, o.base);
  let g = runCommands(o.cwd, o.gate);
  for (let round = 1; !g.ok && round <= o.rounds; round++) {
    if (!sessionId) return { ...g, costUsd, reason: "Gate failed and the agent has no session to resume" };
    const a = o.repair(repairPrompt(g.output), sessionId);
    costUsd += a.costUsd;
    if (!a.ok) return { ...g, costUsd, reason: `repair round ${round}: ${a.reason}` };
    sessionId = a.sessionId ?? sessionId;
    tidyFiles(o.cwd, o.base);
    g = runCommands(o.cwd, o.gate);
  }
  return { ...g, costUsd, reason: g.ok ? "" : "Gate still failing after the repair rounds" };
}
