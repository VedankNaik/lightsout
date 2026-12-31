// Sealed acceptance tests: a timed-out agent call is not counted as $0 (it is charged the call's whole budget).
// What these tests do NOT cover: how the "unknown cost" is shown in `report` (the Task names no field or wording for it),
// the Task record's own bookkeeping across calls (run.ts `advance`, sessionCosts, costByDay), and a real claude or the
// real wrapper process; the wrapper's spawnSync is replaced by a fake that returns what the wrapper would.
import { spawnSync } from "node:child_process";
import { beforeEach, expect, test, vi } from "vitest";
import { TIMEOUT_EXIT } from "./agent-runner.ts";
import { runAgent } from "./agent.ts";

vi.mock("node:child_process", async (orig) => {
  const actual = await orig<typeof import("node:child_process")>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});

const fake = vi.mocked(spawnSync);
const real = (await vi.importActual<typeof import("node:child_process")>("node:child_process")).spawnSync;
const ok = { pid: 1, output: [], signal: null, stderr: "", stdout: "", status: 0 };
beforeEach(() => fake.mockReset().mockImplementation(real as never));

/** Make the wrapper's spawn return this; other spawns (git) go to the real one. */
function wrapperReturns(r: { status: number; stdout: string; stderr?: string }) {
  fake.mockImplementation(((cmd: string, args: string[], opts: object) =>
    String(args?.[0]).endsWith("agent-runner.ts") ? { pid: 1, output: [], signal: null, stderr: "", ...r } : cmd ? (real as Function)(cmd, args, opts) : ok) as never);
}

const call = (maxBudgetUsd: number, timeoutMs = 30 * 60_000) => runAgent({ cwd: process.cwd(), prompt: "build it", model: "m", maxTurns: 20, maxBudgetUsd, timeoutMs });

const usageEvent = JSON.stringify({ type: "assistant", message: { usage: { input_tokens: 1200, output_tokens: 300 }, content: [{ type: "text", text: "working" }] } });

test("a call that timed out after reporting usage is charged its whole budget, not $0", () => {
  wrapperReturns({ status: TIMEOUT_EXIT, stdout: usageEvent + "\n" });
  const r = call(2.5);
  expect(r.ok).toBe(false);
  expect(r.reason).toContain("timed out after 30 minutes");
  expect(r.costUsd).toBe(2.5);
});

test("a timeout with no usage seen at all is charged the budget too, and the budget given is what counts (not an estimate from tokens)", () => {
  wrapperReturns({ status: TIMEOUT_EXIT, stdout: "" });
  expect(call(0.75).costUsd).toBe(0.75);
  wrapperReturns({ status: TIMEOUT_EXIT, stdout: usageEvent });
  expect(call(7).costUsd).toBe(7);
});

test("a retried Task's later timed-out call is charged only what was left of the Task budget it was given", () => {
  // advance() passes `caps.maxBudgetUsd - spent` as maxBudgetUsd: 10 - 6.25 = 3.75.
  wrapperReturns({ status: TIMEOUT_EXIT, stdout: usageEvent });
  expect(call(10 - 6.25).costUsd).toBe(3.75);
});

test("control: a call that finishes keeps the cost its result event reports", () => {
  const result = JSON.stringify({ type: "result", is_error: false, result: "done", session_id: "s1", total_cost_usd: 0.42, num_turns: 3 });
  wrapperReturns({ status: 0, stdout: result });
  const r = call(5);
  expect(r).toMatchObject({ ok: true, costUsd: 0.42, sessionId: "s1", turns: 3, text: "done" });
});

test("control: a crash that is not a timeout is not charged the budget", () => {
  wrapperReturns({ status: 1, stdout: "" });
  const r = call(5);
  expect(r.ok).toBe(false);
  expect(r.reason).toContain("no JSON result");
  expect(r.costUsd).toBe(0);
});
