import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { STALL_EXIT, TIMEOUT_EXIT } from "./agent-runner.ts";
import { agentEnvFor } from "./git.ts";

const runner = fileURLToPath(new URL("./agent-runner.ts", import.meta.url));

export type AgentRun = {
  ok: boolean;
  reason: string;
  costUsd: number;
  /** The call's real cost is unknown (it timed out); `costUsd` then holds the whole budget it was given, counted as spent. */
  costUnknown?: boolean;
  sessionId?: string;
  /** Turns the call used, when claude reports them. */
  turns?: number;
  /** The agent's last message. */
  text?: string;
  /** The sealed-file marker turned up in the agent's tool calls or output. */
  sealedSeen?: boolean;
  stdout: string;
  stderr: string;
};

/** The claude arguments for one Run. A resume doesn't restore the isolation flags, so every call gets them. */
export function agentArgs(o: { model: string; maxTurns: number; maxBudgetUsd: number; resume?: string; plan?: boolean; jsonSchema?: object; plugins?: string[]; images?: string[] }): string[] {
  // stream-json (it needs --verbose) lets the wrapper show each tool call in the Activity feed; the wrapper prints only the result event.
  const args = ["-p", "--output-format", "stream-json", "--verbose", "--model", o.model];
  if (o.resume) args.push("--resume", o.resume);
  args.push("--max-turns", String(o.maxTurns), "--max-budget-usd", String(o.maxBudgetUsd));
  // Nobody is there to answer prompts; lightsout, not the agent, pushes. Skipping permissions would defeat plan mode.
  // SendMessage and ListAgents: two agents with permissions skipped must not talk to each other.
  args.push(...(o.plan ? ["--permission-mode", "plan"] : ["--dangerously-skip-permissions"]), "--disallowedTools", "Bash(git push:*)", "Bash(gh:*)", "SendMessage", "ListAgents");
  // Builds depend only on the Target: no user settings, CLAUDE.md, plugins, skills or hooks.
  args.push("--setting-sources", "project,local");
  // Plugins only when the Target names them (ADR 0013).
  for (const p of o.plugins ?? []) args.push("--plugin-dir", p);
  // No MCP servers or connectors besides ones we pass; we pass none.
  args.push("--strict-mcp-config");
  // Refuse cross-session messages from other agents.
  args.push("--settings", JSON.stringify({ crossSessionInbound: "refuse" }));
  // Claude Code validates the final answer against the schema and re-prompts on a mismatch.
  if (o.jsonSchema) args.push("--json-schema", JSON.stringify(o.jsonSchema));
  if (o.images) args.push("--input-format", "stream-json", "--tools", "");
  return args;
}

/** Attach PNGs directly so a visual reviewer cannot substitute the builder's account of the render. */
export function agentInput(prompt: string, images?: string[]): string {
  if (!images) return prompt;
  const content = [{type:"text", text:prompt}, ...images.map(data => ({type:"image", source:{type:"base64",media_type:"image/png",data}}))];
  return JSON.stringify({type:"user", message:{role:"user",content}}) + "\n";
}

/** One headless Claude Code Run in cwd. The only place lightsout starts an agent. */
export function runAgent(o: {
  cwd: string;
  prompt: string;
  images?: string[];
  model: string;
  maxTurns: number;
  maxBudgetUsd: number;
  timeoutMs: number;
  /** End the call when no event arrives for this long, not counting the wait for a tool result. Off when left out. */
  stallMs?: number;
  /** Session to continue, for a repair round. */
  resume?: string;
  /** Plan mode: the agent reads but changes nothing, and its last message is the plan. */
  plan?: boolean;
  /** JSON Schema of the final answer; leave out when the last message is free text. */
  jsonSchema?: object;
  /** Plugin folders the Target opted in to. */
  plugins?: string[];
  /** Extra environment variable names the Target passes on. */
  passEnv?: string[];
  /** Where tool calls go as Activities: the Target's feed in home, each line starting with prefix. */
  feed?: { home: string; target: string; prefix: string };
  /** Text that must not turn up in the agent's stream: the marker in the stored sealed files. */
  sealMarker?: string;
}): AgentRun {
  const args = agentArgs(o);
  // The wrapper owns the timer: spawnSync's timeout would kill claude but not the processes it started (dev servers).
  const stall = o.stallMs ? ["--stall", String(o.stallMs)] : [];
  const feed = o.feed ? ["--feed", o.feed.home, o.feed.target, o.feed.prefix] : [];
  const mark = o.sealMarker ? ["--marker", o.sealMarker] : [];
  const r = spawnSync(process.execPath, [runner, String(o.timeoutMs), ...stall, ...feed, ...mark, "claude", ...args], {
    cwd: o.cwd,
    input: agentInput(o.prompt, o.images),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    // Backstop only: the wrapper should always exit first.
    timeout: o.timeoutMs + 120_000,
    // Background tasks restart the session after its answer, so the JSON would hold only that last turn.
    // The user's own sessions on this Target share the per-repo auto memory; builds must not read or write it.
    env: { ...agentEnvFor(o.passEnv), CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" },
  });
  const base = { stdout: r.stdout ?? "", stderr: r.stderr ?? "", costUsd: 0 };
  if (r.error) return { ...base, ok: false, reason: r.error.message };
  // No result event arrives on a timeout, so the cost is unknown: count the call's full budget as spent.
  if (r.status === TIMEOUT_EXIT) return { ...base, costUsd: o.maxBudgetUsd, costUnknown: true, ok: false, reason: `agent timed out after ${o.timeoutMs / 60_000} minutes` };
  if (r.status === STALL_EXIT) return { ...base, costUsd: o.maxBudgetUsd, costUnknown: true, ok: false, reason: `agent stalled: no output for ${(o.stallMs ?? 0) / 60_000} minutes` };
  return { ...base, ...readOutput(r.stdout, r.status) };
}

/** Read claude's result event (the `--output-format json` object, which the wrapper picks out of `stream-json`). With a schema the validated object is in `structured_output`; its JSON becomes `text`. */
export function readOutput(stdout: string, status: number | null = 0): Omit<AgentRun, "stdout" | "stderr"> {
  let json: { is_error?: boolean; result?: string; total_cost_usd?: number; session_id?: string; structured_output?: unknown; num_turns?: number; lightsoutSealedSeen?: boolean };
  try {
    json = JSON.parse(stdout);
  } catch {
    return { costUsd: 0, ok: false, reason: `exit ${status}, no JSON result` };
  }
  const costUsd = json.total_cost_usd ?? 0;
  const sealedSeen = json.lightsoutSealedSeen ? true : undefined;
  const turns = typeof json.num_turns === "number" ? json.num_turns : undefined;
  if (json.is_error !== false) return { costUsd, turns, sealedSeen, sessionId: json.session_id, ok: false, reason: `agent error: ${json.result ?? "unknown"}` };
  const text = json.structured_output === undefined || json.structured_output === null ? json.result : JSON.stringify(json.structured_output);
  return { costUsd, turns, sealedSeen, sessionId: json.session_id, text, ok: true, reason: "" };
}
