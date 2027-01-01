// Sealed acceptance tests: setup, Gate and sealed-test commands get a time limit from caps (lightsout, "no time limit").
// NOT covered: the exact cap name is assumed to be `caps.commandMinutes` (the Task only says "set in caps"); the
// private check and fresh-checkout runs; the sealed strength step; the README/spec text; the real 30-minute wait
// (the default is read from config only); non-Windows process-group kill details beyond "no process left".
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { loadTarget, type Target } from "./config.ts";
import { gateWithRepairs } from "./gate.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { advance, start, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const fwd = (p: string) => p.replaceAll("\\", "/");
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
const result = () => JSON.stringify({ summary: "did it", assumptions: [] });
const LIMIT = 0.03; // minutes, about 1.8 s

/** Script body that records its own pid and a grandchild's pid, then never exits. */
const hangBody = (pidFile: string) => `
const fs = require("fs");
const c = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
fs.writeFileSync(${JSON.stringify(pidFile)}, process.pid + " " + c.pid);
setInterval(() => {}, 1000);
`;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function noneAlive(pidFile: string): boolean {
  expect(existsSync(pidFile)).toBe(true);
  const pids = readFileSync(pidFile, "utf8").trim().split(" ").map(Number);
  expect(pids).toHaveLength(2);
  for (let i = 0; i < 30; i++) {
    if (!pids.some(alive)) return true;
    sleep(200);
  }
  return false;
}

function setup(o: { setup?: string[]; gate?: string[]; sealed?: { run: string; file: string }; commandMinutes?: number }) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  let repairs = 0;
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), o.sealed!.file);
        return agentRun(JSON.stringify({ files: ["x.test.js"] }));
      }
      if (opts.resume) {
        repairs++;
        return agentRun(result());
      }
      writeFileSync(join(opts.cwd, "a.txt"), "a");
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return agentRun(result());
    },
    gate: gateWithRepairs,
    deliver: () => "https://x/pr/1",
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const caps = { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 5, repairRounds: 2, ...(o.commandMinutes === undefined ? {} : { commandMinutes: o.commandMinutes }) };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: o.setup ?? [], gate: o.gate ?? [], model: "m", plugins: [], caps, ...(o.sealed ? { sealed: { run: o.sealed.run } } : {}) } as unknown as Target;
  const run = () => {
    const t0 = Date.now();
    const rec = start("t", target, "Add a thing", home, deps);
    const out = advance(rec, target, home, deps);
    return { out, seconds: (Date.now() - t0) / 1000 };
  };
  return { run, repairs: () => repairs };
}

function hangScript(name: string) {
  const dir = tmp();
  const pidFile = join(dir, "pids.txt");
  writeFileSync(join(dir, name), hangBody(pidFile));
  return { command: `node "${fwd(join(dir, name))}"`, name, pidFile };
}

test("a setup command that never exits stops the Task within the limit, names the command, leaves no process", () => {
  const h = hangScript("hang-setup-7431.js");
  const s = setup({ setup: [h.command], commandMinutes: LIMIT });
  const { out, seconds } = s.run();
  expect(out.state).toBe("stopped");
  expect(out.reason).toContain("hang-setup-7431.js");
  expect(out.reason).toMatch(/time|limit/i);
  expect(seconds).toBeLessThan(25);
  expect(noneAlive(h.pidFile)).toBe(true);
});

test("a Gate command that never exits stops the Task, names the command, starts no repair round, leaves no process", () => {
  const h = hangScript("hang-gate-9926.js");
  const s = setup({ gate: [h.command], commandMinutes: LIMIT });
  const { out, seconds } = s.run();
  expect(out.state).toBe("stopped");
  expect(out.reason).toContain("hang-gate-9926.js");
  expect(out.reason).toMatch(/time|limit/i);
  expect(out.reason).not.toMatch(/still failing/i);
  expect(s.repairs()).toBe(0); // a timeout is not a test failure
  expect(seconds).toBeLessThan(25);
  expect(noneAlive(h.pidFile)).toBe(true);
});

test("a failing Gate (not a timeout) still gets its repair rounds under the same limit", () => {
  const s = setup({ gate: [`node -e "process.exit(1)"`], commandMinutes: LIMIT });
  const { out } = s.run();
  expect(out.state).toBe("stopped");
  expect(out.reason).toMatch(/still failing/i);
  expect(s.repairs()).toBe(2);
});

test("a sealed-test command that never exits stops the Task, names the command, starts no repair round, leaves no process", () => {
  const dir = tmp();
  const pidFile = join(dir, "pids.txt");
  // Fails at once on the base (no a.txt yet), hangs once the agent's change is there.
  const file = `if (!require("fs").existsSync("a.txt")) process.exit(1);\n${hangBody(pidFile)}`;
  const s = setup({ sealed: { run: "node {files}", file }, commandMinutes: LIMIT });
  const { out, seconds } = s.run();
  expect(out.state).toBe("stopped");
  expect(out.reason).toContain("x.test.js");
  expect(out.reason).toMatch(/time|limit/i);
  expect(out.reason).not.toMatch(/still failing/i);
  expect(s.repairs()).toBe(0);
  expect(seconds).toBeLessThan(25);
  expect(noneAlive(pidFile)).toBe(true);
});

test("control: quick setup and Gate commands under the limit ship the PR", () => {
  const s = setup({ setup: [`node -e "process.exit(0)"`], gate: [`node -e "console.log('ok')"`], commandMinutes: LIMIT });
  const { out } = s.run();
  expect(out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  expect(s.repairs()).toBe(0);
});

test("config: caps default to a 30-minute command limit and accept an override", () => {
  const repo = tmp();
  const f = (caps?: object) => {
    const p = join(tmp(), "target.json");
    writeFileSync(p, JSON.stringify({ path: repo, ...(caps ? { caps } : {}) }));
    return p;
  };
  expect((loadTarget(f()) as unknown as { caps: { commandMinutes: number } }).caps.commandMinutes).toBe(30);
  expect((loadTarget(f({ commandMinutes: 5 })) as unknown as { caps: { commandMinutes: number } }).caps.commandMinutes).toBe(5);
  expect(() => loadTarget(f({ commandMinutes: 0 }))).toThrow();
});
