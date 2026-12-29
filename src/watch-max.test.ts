import { expect, test } from "vitest";
import { canMoveOn } from "./run.ts";
import type { TaskRecord } from "./task.ts";

const rec = (o: Partial<TaskRecord>) => ({ history: [], ...o }) as unknown as TaskRecord;

test("canMoveOn: done and person-only waits are final", () => {
  expect(canMoveOn(rec({ state: "done" }))).toBe(false);
  expect(canMoveOn(rec({ state: "waiting", waitingFor: { kind: "plan", text: "p" } as never }))).toBe(false);
  expect(canMoveOn(rec({ state: "waiting", waitingFor: { kind: "question", text: "q", risk: "high" } as never }))).toBe(false);
  expect(canMoveOn(rec({ state: "waiting", waitingFor: { kind: "question", text: "q", risk: "low", default: "x" } as never }))).toBe(true);
});

test("canMoveOn: a stop with an automatic retry to come keeps watch running", () => {
  expect(canMoveOn(rec({ state: "stopped", reason: "You've hit your usage limit" }))).toBe(true);
  expect(canMoveOn(rec({ state: "stopped", reason: "ECONNRESET" }))).toBe(true);
  expect(canMoveOn(rec({ state: "stopped", reason: "ECONNRESET", autoRetries: 5 }))).toBe(false);
  expect(canMoveOn(rec({ state: "stopped", reason: "setup failed" }))).toBe(false);
});
