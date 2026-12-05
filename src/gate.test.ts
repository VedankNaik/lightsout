import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { gateWithRepairs, runCommands } from "./gate.ts";
import { git } from "./git.ts";

const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-"));
  git(dir, ["init", "-q"]);
  git(dir, ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "base"]);
  return dir;
};
const cwd = repo();
const ok = (cost = 1): AgentRun => ({ ok: true, reason: "", costUsd: cost, sessionId: "s2", stdout: "", stderr: "" });
// Passes once the marker file exists; the fake agent creates it.
const gate = [`node -e "process.exit(require('fs').existsSync('fixed')?0:1)"`];
const fix = () => runCommands(cwd, [`node -e "require('fs').writeFileSync('fixed','')"`]);

test("runCommands stops at the first failure and keeps the output", () => {
  const r = runCommands(cwd, ["echo one", "node -e \"process.exit(3)\"", "echo never"]);
  expect(r.ok).toBe(false);
  expect(r.output).toContain("one");
  expect(r.output).not.toContain("never");
});

test("a passing Gate needs no agent", () => {
  const r = gateWithRepairs({ base: "HEAD", cwd, gate: ["echo hi"], rounds: 2, sessionId: "s", repair: () => { throw new Error("called"); } });
  expect(r.ok).toBe(true);
});

test("a failing Gate resumes the session with the output, then passes", () => {
  const seen: string[] = [];
  const r = gateWithRepairs({
    base: "HEAD", cwd, gate, rounds: 2, sessionId: "s1",
    repair: (prompt, id) => { seen.push(id, prompt); fix(); return ok(); },
  });
  expect(r).toMatchObject({ ok: true, costUsd: 1 });
  expect(seen[0]).toBe("s1");
  expect(seen[1]).toContain("$ node -e");
});

test("a Gate that keeps failing stops after the repair rounds", () => {
  const dir = repo();
  let calls = 0;
  const r = gateWithRepairs({ base: "HEAD", cwd: dir, gate: ["node -e \"process.exit(1)\""], rounds: 2, sessionId: "s", repair: () => (calls++, ok()) });
  expect(calls).toBe(2);
  expect(r).toMatchObject({ ok: false, costUsd: 2 });
});

test("a failed repair run ends the loop", () => {
  const r = gateWithRepairs({ base: "HEAD", cwd: repo(), gate: ["node -e \"process.exit(1)\""], rounds: 2, sessionId: "s", repair: () => ({ ...ok(0), ok: false, reason: "boom" }) });
  expect(r.ok).toBe(false);
  expect(r.reason).toContain("boom");
});

