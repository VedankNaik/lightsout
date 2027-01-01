import { spawn, spawnSync } from "node:child_process";
import { isAbsolute, relative } from "node:path";
import { createInterface } from "node:readline";
import { appendActivity } from "./activity.ts";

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

/** Exit code when the agent sent no event for the stall limit. */
export const STALL_EXIT = 125;

/** Tool calls an event starts (assistant `tool_use`) and ends (user `tool_result`), by id. */
export function readToolIds(line: string): { started: string[]; finished: string[] } {
  const none = { started: [], finished: [] };
  let e: { type?: string; message?: { content?: unknown } };
  try {
    e = JSON.parse(line);
  } catch {
    return none;
  }
  const content = Array.isArray(e.message?.content) ? (e.message!.content as { type?: string; id?: string; tool_use_id?: string }[]) : [];
  if (e.type === "assistant") return { started: content.filter((c) => c?.type === "tool_use" && c.id).map((c) => c.id!), finished: [] };
  if (e.type === "user") return { started: [], finished: content.filter((c) => c?.type === "tool_result" && c.tool_use_id).map((c) => c.tool_use_id!) };
  return none;
}

const summarized = ["file_path", "command", "pattern", "description", "url", "query", "path"];

/** One line of claude's `stream-json` output: an Activity per tool call ("Edit src/a.ts", "Bash pnpm test"), and the result event as is. */
export function readEvent(line: string, cwd: string): { tools: string[]; result?: string } {
  let e: { type?: string; message?: { content?: { type: string; name?: string; input?: Record<string, unknown> }[] } };
  try {
    e = JSON.parse(line);
  } catch {
    return { tools: [] };
  }
  if (e.type === "result") return { tools: [], result: line };
  if (e.type !== "assistant") return { tools: [] };
  const tools = (e.message?.content ?? [])
    .filter((c) => c.type === "tool_use" && c.name !== "StructuredOutput")
    .map((c) => {
      const key = summarized.find((k) => typeof c.input?.[k] === "string");
      if (!key) return c.name!;
      let v = (c.input![key] as string).split("\n")[0];
      if (key === "file_path" || key === "path") {
        const rel = relative(cwd, v);
        if (rel && !rel.startsWith("..") && !isAbsolute(rel)) v = rel.replaceAll("\\", "/");
      }
      return `${c.name} ${v.slice(0, 100)}`;
    });
  return { tools };
}

/** The result event with a flag: the sealed-file marker turned up in the agent's stream. */
export function markSeen(result: string): string {
  try {
    return JSON.stringify({ ...JSON.parse(result), lightsoutSealedSeen: true });
  } catch {
    return result;
  }
}

/**
 * Usage: node agent-runner.ts <timeoutMs> [--stall <ms>] [--feed <home> <target> <prefix>] [--marker <text>] <command> [args...].
 * Runs claude with stdin passed through, reads its `stream-json` output, writes each tool call to the Target's Activity feed
 * as "<prefix> <tool>", ends the call (exit 125) when no event arrives for --stall ms (the wait between a tool call and its result does not count), and prints only the last result event, which is what `--output-format json` would have printed.
 */
if (import.meta.main) {
  let [ms, ...rest] = process.argv.slice(2);
  let feed: string[] | undefined;
  let stallMs = 0;
  if (rest[0] === "--stall") [stallMs, rest] = [Number(rest[1]), rest.slice(2)];
  if (rest[0] === "--feed") [feed, rest] = [rest.slice(1, 4), rest.slice(4)];
  let marker = "";
  if (rest[0] === "--marker") [marker, rest] = [rest[1]!, rest.slice(2)];
  const [command, ...args] = rest;
  // detached makes the child a process group leader, so process.kill(-pid) reaches its descendants.
  const child = spawn(command, args, { stdio: ["inherit", "pipe", "inherit"], detached: process.platform !== "win32" });
  let result = "";
  let timedOut = false;
  let stalled = false;
  const pending = new Set<string>();
  let stallTimer: NodeJS.Timeout | undefined;
  // Runs out only while no tool call waits for its result: a slow test suite sends no events and is not quiet.
  const rearm = () => {
    clearTimeout(stallTimer);
    if (!(stallMs > 0) || pending.size > 0) return;
    stallTimer = setTimeout(() => {
      stalled = true;
      console.error(`agent stalled: no event for ${stallMs / 60_000} minutes`);
      if (child.pid) killTree(child.pid);
    }, stallMs);
  };
  rearm();
  let seen = false;
  createInterface({ input: child.stdout! }).on("line", (line) => {
    if (marker && line.includes(marker)) seen = true;
    const ids = readToolIds(line);
    for (const id of ids.started) pending.add(id);
    for (const id of ids.finished) pending.delete(id);
    rearm();
    const e = readEvent(line, process.cwd());
    if (e.result) result = e.result;
    if (feed) for (const t of e.tools) appendActivity(feed[0], feed[1], `${feed[2]} ${t}`);
  });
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
    clearTimeout(stallTimer);
    process.stdout.write(seen && result ? markSeen(result) : result, () => process.exit(timedOut ? TIMEOUT_EXIT : stalled ? STALL_EXIT : (code ?? 1)));
  });
}
