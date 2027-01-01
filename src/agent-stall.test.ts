// What these tests do not cover: runAgent's wiring of caps.stallMinutes into the wrapper (it needs a real `claude` on PATH),
// the exact exit code of a stalled call, and killing the stalled agent's child processes (agent-runner.test.ts covers that for the wall-clock timer).
// They assume the interface `agent-runner.ts <timeoutMs> --stall <ms> [--feed ...] <command>` and `caps.stallMinutes` in the Target config.
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { Target } from "./config.ts";

const runner = fileURLToPath(new URL("./agent-runner.ts", import.meta.url));
const STALL = 1500;
const result = JSON.stringify({ type: "result", is_error: false, result: "done" });
const toolUse = (id: string, command: string) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } });
const toolResult = (id: string) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
const text = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "thinking" }] } });

/** A fake claude that plays steps: emit a line, or wait ms. */
function run(steps: (string | number)[], wallMs = 60_000) {
  const script = `const steps = ${JSON.stringify(steps)};
(async () => { for (const s of steps) { if (typeof s === "number") await new Promise((r) => setTimeout(r, s)); else process.stdout.write(s + "\\n"); } })();`;
  const start = Date.now();
  const r = spawnSync(process.execPath, [runner, String(wallMs), "--stall", String(STALL), process.execPath, "-e", script], { encoding: "utf8", timeout: 30_000, input: "" });
  return { ...r, elapsed: Date.now() - start };
}

test("a call that sends nothing for the limit is ended, with a reason saying it stalled", () => {
  const r = run([text, 20_000, result]);
  expect(r.status).not.toBe(0);
  expect(r.status).not.toBe(127);
  expect(r.elapsed).toBeGreaterThanOrEqual(STALL);
  expect(r.stderr).toMatch(/stall/i);
  expect(r.stdout).toBe("");
  expect(r.elapsed).toBeLessThan(15_000);
});

test("a call that hangs before its first event is ended", () => {
  const r = run([20_000, result]);
  expect(r.status).not.toBe(0);
  expect(r.status).not.toBe(127);
  expect(r.elapsed).toBeGreaterThanOrEqual(STALL);
  expect(r.stderr).toMatch(/stall/i);
  expect(r.elapsed).toBeLessThan(15_000);
});

test("control: a call that keeps sending events, each sooner than the limit, runs past the limit and finishes", () => {
  // 6 events 700 ms apart is 4.2 s in all, well over the 1.5 s limit; no gap reaches it.
  const r = run([text, 700, text, 700, text, 700, text, 700, text, 700, text, 700, result]);
  expect(r.status).toBe(0);
  expect(r.stdout).toBe(result);
  expect(r.stderr).not.toMatch(/stall/i);
});

test("a call waiting on a long tool run is not ended", () => {
  // The Bash call is silent for 4 s, more than twice the limit.
  const r = run([toolUse("t1", "pnpm test"), 4000, toolResult("t1"), result]);
  expect(r.status).toBe(0);
  expect(r.stdout).toBe(result);
  expect(r.stderr).not.toMatch(/stall/i);
});

test("with two tool calls out and only one answered, the call is still waiting", () => {
  const r = run([toolUse("a", "pnpm test"), toolUse("b", "pnpm lint"), 700, toolResult("a"), 3000, toolResult("b"), result]);
  expect(r.status).toBe(0);
  expect(r.stdout).toBe(result);
});

test("the quiet timer starts again once the tool result arrives: silence after it is a stall", () => {
  const r = run([toolUse("t1", "pnpm test"), 500, toolResult("t1"), 20_000, result]);
  expect(r.status).not.toBe(0);
  expect(r.status).not.toBe(127);
  expect(r.elapsed).toBeGreaterThanOrEqual(STALL);
  expect(r.stderr).toMatch(/stall/i);
  expect(r.elapsed).toBeLessThan(15_000);
});

test("a stalled call is not mistaken for the wall-clock timeout, and the wall-clock timeout still wins when it is shorter", () => {
  const r = run([text, 20_000, result], 500);
  expect(r.status).toBe(124);
});

test("caps.stallMinutes defaults to 15 and can be set", () => {
  const path = mkdtempSync(join(tmpdir(), "stall-"));
  const base = { path, base: "main", intake: "text", delivery: "pr", notify: [] };
  expect(Target.parse(base).caps).toMatchObject({ stallMinutes: 15, wallMinutes: 120 });
  expect(Target.parse({ ...base, caps: { stallMinutes: 5 } }).caps.stallMinutes).toBe(5);
  expect(() => Target.parse({ ...base, caps: { stallMinutes: 0 } })).toThrow();
});
