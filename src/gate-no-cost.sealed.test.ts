// Covers: gateWithRepairs returns no costUsd field, on every exit path (pass, repaired, still failing, failed repair, no session).
// Does not cover: that cost is still booked per call in run.ts's agent wrapper, or the type-level return signature (pnpm typecheck).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { gateWithRepairs, runCommands } from "./gate.ts";
import { git } from "./git.ts";

const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-nocost-"));
  git(dir, ["init", "-q"]);
  git(dir, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "base"]);
  return dir;
};
const run = (cost: number): AgentRun => ({ ok: true, reason: "", costUsd: cost, sessionId: "s2", stdout: "", stderr: "" });
const failing = ['node -e "process.exit(1)"'];

test("a repaired Gate result has no costUsd even though the repair cost money", () => {
  const cwd = repo();
  const r = gateWithRepairs({
    base: "HEAD", cwd, rounds: 2, sessionId: "s1",
    gate: [`node -e "process.exit(require('fs').existsSync('fixed')?0:1)"`],
    repair: () => { runCommands(cwd, [`node -e "require('fs').writeFileSync('fixed','')"`]); return run(1.25); },
  });
  expect(r.ok).toBe(true);
  expect("costUsd" in r).toBe(false);
});

test("a Gate that keeps failing reports no costUsd after two paid rounds", () => {
  const r = gateWithRepairs({ base: "HEAD", cwd: repo(), gate: failing, rounds: 2, sessionId: "s", repair: () => run(0.5) });
  expect(r.ok).toBe(false);
  expect(r.reason).toBe("Gate still failing after the repair rounds");
  expect("costUsd" in r).toBe(false);
});

test("a failed repair run reports no costUsd", () => {
  const r = gateWithRepairs({ base: "HEAD", cwd: repo(), gate: failing, rounds: 2, sessionId: "s", repair: () => ({ ...run(3), ok: false, reason: "boom" }) });
  expect(r.ok).toBe(false);
  expect(r.reason).toBe("repair round 1: boom");
  expect("costUsd" in r).toBe(false);
});

test("a failing Gate with no session reports no costUsd", () => {
  const r = gateWithRepairs({ base: "HEAD", cwd: repo(), gate: failing, rounds: 2, repair: () => { throw new Error("called"); } });
  expect(r.ok).toBe(false);
  expect(r.reason).toBe("Gate failed and the agent has no session to resume");
  expect("costUsd" in r).toBe(false);
});

test("control: a passing Gate still returns ok, its output and an empty reason, with no agent call", () => {
  const r = gateWithRepairs({ base: "HEAD", cwd: repo(), gate: ["echo hi"], rounds: 2, sessionId: "s", repair: () => { throw new Error("called"); } });
  expect(r.ok).toBe(true);
  expect(r.output).toContain("hi");
  expect(r.reason).toBe("");
  expect("costUsd" in r).toBe(false);
});
