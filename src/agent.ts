import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { TIMEOUT_EXIT } from "./agent-runner.ts";
import { gitEnv } from "./git.ts";

const runner = fileURLToPath(new URL("./agent-runner.ts", import.meta.url));

export type AgentRun = {
  ok: boolean;
  reason: string;
  costUsd: number;
  sessionId?: string;
  /** The agent's last message. */
  text?: string;
  stdout: string;
  stderr: string;
};

/** One headless Claude Code Run in cwd. The only place lightsout starts an agent. */
export function runAgent(o: {
  cwd: string;
  prompt: string;
  model: string;
  maxTurns: number;
  maxBudgetUsd: number;
  timeoutMs: number;
  /** Session to continue, for a repair round. */
  resume?: string;
  /** Plan mode: the agent reads but changes nothing, and its last message is the plan. */
  plan?: boolean;
}): AgentRun {
  const args = ["-p", "--output-format", "json", "--model", o.model];
  if (o.resume) args.push("--resume", o.resume);
  args.push("--max-turns", String(o.maxTurns), "--max-budget-usd", String(o.maxBudgetUsd));
  // Nobody is there to answer prompts; lightsout, not the agent, pushes. Skipping permissions would defeat plan mode.
  args.push(...(o.plan ? ["--permission-mode", "plan"] : ["--dangerously-skip-permissions"]), "--disallowedTools", "Bash(git push:*)");
  // The wrapper owns the timer: spawnSync's timeout would kill claude but not the processes it started (dev servers).
  const r = spawnSync(process.execPath, [runner, String(o.timeoutMs), "claude", ...args], {
    cwd: o.cwd,
    input: o.prompt,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    // Backstop only: the wrapper should always exit first.
    timeout: o.timeoutMs + 120_000,
    // Background tasks restart the session after its answer, so the JSON would hold only that last turn.
    env: { ...gitEnv, CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1" },
  });
  const base = { stdout: r.stdout ?? "", stderr: r.stderr ?? "", costUsd: 0 };
  if (r.error) return { ...base, ok: false, reason: r.error.message };
  if (r.status === TIMEOUT_EXIT) return { ...base, ok: false, reason: `agent timed out after ${o.timeoutMs / 60_000} minutes` };
  let json: { is_error?: boolean; result?: string; total_cost_usd?: number; session_id?: string };
  try {
    json = JSON.parse(r.stdout);
  } catch {
    return { ...base, ok: false, reason: `exit ${r.status}, no JSON result` };
  }
  const costUsd = json.total_cost_usd ?? 0;
  if (json.is_error !== false) return { ...base, costUsd, sessionId: json.session_id, ok: false, reason: `agent error: ${json.result ?? "unknown"}` };
  return { ...base, costUsd, sessionId: json.session_id, text: json.result, ok: true, reason: "" };
}
