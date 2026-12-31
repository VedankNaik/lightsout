import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { benchRun, type BenchEntry } from "./bench.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import type { Deps } from "./run.ts";

// Acceptance tests for the bench baseline: `benchRun({ baseline: true })` also gives every suite Task to ONE plain agent
// call (same model, same caps) and scores it with the sealed tests and the Gate, and the lines report both sets of numbers.
// They do not cover the CLI flag spelling, the exact wording of the lines (only their numbers and key words), the results
// file layout, --resume of a baseline, or a real agent, real Gate or network.

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
// The sealed test: a.txt must start with "ok".
const check = `process.exit(require("fs").existsSync("a.txt") && require("fs").readFileSync("a.txt", "utf8").startsWith("ok") ? 0 : 1)`;
const entry = (n: number): BenchEntry => ({
  runId: `r${n}`,
  task: { id: `${n}`, title: `Task ${n}`, body: `do task ${n}`, source: `github:${n}` },
  baseSha: "",
  sealed: [{ path: "c.check.js", sha256: createHash("sha256").update(check).digest("hex"), content: check }],
});

type Call = { prompt: string; cwd: string; model: string; maxTurns: number; maxBudgetUsd: number; resume?: string; plan?: boolean };
const ok = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s", text, stdout: "{}", stderr: "", turns: 3 });
const done = JSON.stringify({ summary: "did it", assumptions: [] });
const writes = (content: string, cwd: string) => {
  writeFileSync(join(cwd, "a.txt"), content);
  git(cwd, ["add", "-A"]);
  git(cwd, ["commit", "-q", "-m", "work"]);
};

function setup(agentFor: (call: Call) => AgentRun) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const sha = git(repo, ["rev-parse", "HEAD"]);
  const home = tmp();
  const calls: Call[] = [];
  const deps: Deps = {
    agent: (o) => {
      const c = o as unknown as Call;
      calls.push(c);
      return agentFor(c);
    },
    // The Gate fails on any a.txt that says "bad".
    gate: (g: { cwd: string }) => {
      const f = join(g.cwd, "a.txt");
      let bad = false;
      try { bad = readFileSync(f, "utf8").includes("bad"); } catch { /* no file */ }
      return bad ? { ok: false, output: "gate: bad", costUsd: 0, reason: "gate failed" } : { ok: true, output: "gate", costUsd: 0, reason: "" };
    },
    deliver: () => { throw new Error("deliver must not run"); },
    merge: () => { throw new Error("merge must not run"); },
    post: () => { throw new Error("post must not run"); },
    comments: () => [],
    ping: async () => { throw new Error("ping must not run"); },
    load: () => { throw new Error("load"); },
    issues: () => [],
    issueState: () => "CLOSED",
  } as unknown as Deps;
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: true, merge: true, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: ["true"], model: "m", plugins: [], caps: { maxTurns: 7, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, sealed: { run: "node {files}", mutants: 10 } } as unknown as Target;
  const suiteFile = join(tmp(), "t.bench.json");
  const configFile = join(tmp(), "t.json");
  writeFileSync(configFile, '{"x":1}');
  const writeSuite = (ns: number[]) => writeFileSync(suiteFile, JSON.stringify(ns.map((n) => ({ ...entry(n), baseSha: sha }))));
  const run = (o: { runs?: number; model?: string; baseline?: boolean } = {}) =>
    benchRun({ name: "t", target, suiteFile, configFile, root: process.cwd(), home, deps, now: new Date("2026-12-01T10:00:00Z"), ...o } as Parameters<typeof benchRun>[0]);
  return { calls, writeSuite, run };
}

const taskOf = (p: string) => /do task (\d)/.exec(p)?.[1];
const baselineLine = (lines: string[]) => lines.find((l) => /baseline/i.test(l) && /pass rate/.test(l)) ?? "";

test("baseline: both sets of numbers, one agent call per Task, scored by the sealed tests and the Gate", () => {
  // Task 1 is right; task 2 is wrong; task 3 passes the sealed test but trips the Gate.
  const s = setup((c) => (writes({ "1": "ok", "2": "no", "3": "ok-bad" }[taskOf(c.prompt)!] ?? "no", c.cwd), ok(done)));
  s.writeSuite([1, 2, 3]);
  const { lines } = s.run({ baseline: true });
  expect(s.calls).toHaveLength(6); // 3 through the pipeline + 3 plain calls
  expect(lines).toContain("#1 pass");
  expect(lines).toContain("#2 fail");
  expect(lines).toContain("#3 fail");
  expect(lines.some((l) => /^pass rate 1\/3, cost \$1\.5,/.test(l))).toBe(true);
  const b = baselineLine(lines);
  expect(b).toMatch(/pass rate 1\/3/);
  expect(b).toMatch(/cost \$1\.5\b/);
  expect(b).toMatch(/[\d.]+ minutes/);
});

test("baseline: same model and caps, no resume, no plan, and the sealed tests are not in the prompt", () => {
  const s = setup((c) => (writes("ok", c.cwd), ok(done)));
  s.writeSuite([1]);
  s.run({ baseline: true, model: "other" });
  expect(s.calls).toHaveLength(2);
  for (const c of s.calls) {
    expect(c.model).toBe("other");
    expect(c.maxTurns).toBe(7);
    expect(c.maxBudgetUsd).toBe(100);
    expect(c.resume).toBeUndefined();
    expect(c.prompt).toContain("do task 1");
    expect(c.prompt).not.toContain("c.check.js");
    expect(c.prompt).not.toContain("startsWith");
  }
});

test("baseline: a question is not answered and no repair round is given, so the Task makes one call", () => {
  let n = 0;
  const s = setup(() => (n++ === 0 || n === 3 ? ok(JSON.stringify({ summary: "?", assumptions: [], question: { text: "which?", risk: "high", default: "A" } })) : ok(done)));
  s.writeSuite([1]);
  const { lines } = s.run({ baseline: true });
  // The pipeline asks once and then assumes (2 calls); the baseline stops after its single call.
  expect(s.calls).toHaveLength(3);
  expect(baselineLine(lines)).toMatch(/pass rate 0\/1/);
});

test("baseline: an agent that rewrites the sealed test to always pass is not a pass", () => {
  const s = setup((c) => {
    writeFileSync(join(c.cwd, "c.check.js"), "process.exit(0)");
    writes("no", c.cwd);
    return ok(done);
  });
  s.writeSuite([1]);
  const { lines } = s.run({ baseline: true });
  expect(baselineLine(lines)).toMatch(/pass rate 0\/1/);
});

test("baseline: an agent that says it is done but changed nothing is a fail, not an error", () => {
  const s = setup(() => ok(done));
  s.writeSuite([1, 2]);
  const { lines } = s.run({ baseline: true });
  const b = baselineLine(lines);
  expect(b).toMatch(/pass rate 0\/2/);
});

test("baseline: --runs k shows the number of runs and calls the agent k times per Task", () => {
  const s = setup((c) => (writes("ok", c.cwd), ok(done)));
  s.writeSuite([1]);
  const { lines } = s.run({ baseline: true, runs: 3 });
  expect(s.calls).toHaveLength(6);
  const b = baselineLine(lines);
  expect(b).toMatch(/pass rate 3\/3/);
  expect(b).toMatch(/\b3 runs\b|runs:? 3\b/i);
  expect(b).toMatch(/cost \$1\.5\b/);
});

test("baseline: says the suite holds only Tasks lightsout already merged, which favours lightsout", () => {
  const s = setup((c) => (writes("ok", c.cwd), ok(done)));
  s.writeSuite([1]);
  const text = s.run({ baseline: true }).lines.join("\n");
  expect(text).toMatch(/already merged|only .*merged/i);
  expect(text).toMatch(/favou?rs? lightsout|bias/i);
});

test("control: without baseline the output and the agent calls are what they were", () => {
  const s = setup((c) => (writes(taskOf(c.prompt) === "1" ? "ok" : "no", c.cwd), ok(done)));
  s.writeSuite([1, 2]);
  const { lines } = s.run();
  expect(s.calls).toHaveLength(2);
  expect(lines).toEqual(["#1 pass", "#2 fail", expect.stringMatching(/^pass rate 1\/2, cost \$1, [\d.]+ minutes$/)]);
  expect(lines.join("\n")).not.toMatch(/baseline/i);
});
