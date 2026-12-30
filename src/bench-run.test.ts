import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { benchRun, cloneAt, type BenchEntry } from "./bench.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import type { Deps } from "./run.ts";

// Covers the replay loop with a stub agent. It does not run a real agent, a real Gate or a network.

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const check = `process.exit(require("fs").existsSync("a.txt") && require("fs").readFileSync("a.txt", "utf8") === "ok" ? 0 : 1)`;
const entry = (n: number): BenchEntry => ({
  runId: `r${n}`,
  task: { id: `${n}`, title: `Task ${n}`, body: `do task ${n}`, source: `github:${n}` },
  baseSha: "",
  sealed: [{ path: "c.check.js", sha256: createHash("sha256").update(check).digest("hex"), content: check }],
});

function setup(agentFor: (prompt: string, cwd: string) => AgentRun) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const sha = git(repo, ["rev-parse", "HEAD"]);
  const home = tmp();
  const calls: string[] = [];
  const deps: Deps = {
    agent: (o) => (calls.push(o.prompt), agentFor(o.prompt, o.cwd)),
    gate: () => ({ ok: true, output: "gate", costUsd: 0, reason: "" }),
    deliver: () => { throw new Error("deliver must not run"); },
    merge: () => { throw new Error("merge must not run"); },
    post: () => { throw new Error("post must not run"); },
    comments: () => [],
    ping: async () => { throw new Error("ping must not run"); },
    load: () => { throw new Error("load"); },
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: true, merge: true, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, sealed: { run: "node {files}", mutants: 10 } } as Target;
  const suiteFile = join(tmp(), "t.bench.json");
  const configFile = join(tmp(), "t.json");
  writeFileSync(configFile, '{"x":1}');
  const writeSuite = (ns: number[]) => writeFileSync(suiteFile, JSON.stringify(ns.map((n) => ({ ...entry(n), baseSha: sha }))));
  const run = (o: { runs?: number; model?: string; resume?: boolean; now?: Date; sleep?: (ms: number) => void } = {}) => benchRun({ name: "t", target, suiteFile, configFile, root: process.cwd(), home, deps, ...o });
  return { repo, sha, home, calls, writeSuite, run, configFile, suiteFile };
}

const ok = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s", text, stdout: "{}", stderr: "", turns: 3 });
const writes = (content: string, cwd: string) => {
  writeFileSync(join(cwd, "a.txt"), content);
  git(cwd, ["add", "-A"]);
  git(cwd, ["commit", "-q", "-m", "work"]);
};
const done = JSON.stringify({ summary: "did it", assumptions: [] });

test("replays a pass and a fail, stamps the results, and leaves the Target and tasks/ alone", () => {
  const s = setup((p, cwd) => (writes(p.includes("do task 1") ? "ok" : "no", cwd), ok(done)));
  s.writeSuite([1, 2]);
  const branches = git(s.repo, ["branch", "--list"]);
  const { lines, file, results } = s.run({ now: new Date("2026-12-01T10:00:00Z") });
  expect(lines).toEqual(["#1 pass", "#2 fail", expect.stringMatching(/^pass rate 1\/2, cost \$1, [\d.]+ minutes$/)]);
  expect(results).toMatchObject({ model: "m", runs: 1, config: createHash("sha256").update('{"x":1}').digest("hex"), lightsout: git(process.cwd(), ["rev-parse", "HEAD"]) });
  expect(results.replays.map((r) => [r.runId, r.outcome, r.turns, r.costUsd])).toEqual([["r1", "pass", 3, 0.5], ["r2", "fail", 3, 0.5]]);
  expect(JSON.parse(readFileSync(file, "utf8")).replays).toHaveLength(2);
  expect(git(s.repo, ["branch", "--list"])).toBe(branches);
  expect(git(s.repo, ["worktree", "list"]).split("\n")).toHaveLength(1);
  expect(existsSync(join(s.home, "tasks"))).toBe(false);
  expect(existsSync(join(s.home, "bench", "t", "20261201100000000", "r1", "gate.log"))).toBe(true);
  expect(existsSync(join(s.home, "bench", "t", "20261201100000000", "r1-clone"))).toBe(false);
});

test("the clone holds only the base commit", () => {
  const s = setup(() => ok(done));
  git(s.repo, ["commit", "-q", "--allow-empty", "-m", "later"]);
  const dir = join(tmp(), "c");
  cloneAt(s.repo, s.sha, dir);
  expect(git(dir, ["log", "--all", "--format=%H"])).toBe(s.sha);
  expect(git(dir, ["remote"])).toBe("");
});

test("a second bench compares with the first; a new Task is (new)", () => {
  const s = setup((p, cwd) => (writes(p.includes("do task 1") ? "ok" : "no", cwd), ok(done)));
  s.writeSuite([1, 2]);
  s.run({ now: new Date("2026-12-01T10:00:00Z") });
  s.writeSuite([1, 2, 3]);
  const { lines } = s.run({ now: new Date("2026-12-02T10:00:00Z") });
  expect(lines.slice(0, 3)).toEqual(["#1 pass (was pass)", "#2 fail (was fail)", "#3 fail (new)"]);
  expect(lines[3]).toMatch(/^pass rate 1\/2,/);
});

test("--runs k reports passes out of k", () => {
  const s = setup((p, cwd) => (writes("ok", cwd), ok(done)));
  s.writeSuite([1]);
  expect(s.run({ runs: 3 }).lines[0]).toBe("#1 3/3 passed");
});

test("a usage-limit stop is retried, then reported as error and left out of the pass rate", () => {
  const s = setup(() => ({ ok: false, reason: "agent error: You've hit your 5-hour limit", costUsd: 0, stdout: "", stderr: "" }));
  s.writeSuite([1]);
  const waits: number[] = [];
  const { lines, results } = s.run({ sleep: (ms) => waits.push(ms) });
  expect(waits).toHaveLength(5);
  expect(lines[0]).toBe("#1 error");
  expect(lines[1]).toMatch(/^pass rate 0\/0,/);
  expect(results.replays[0].outcome).toBe("error");
});

test("a question becomes an Assumption and the build goes on", () => {
  let n = 0;
  const s = setup((p, cwd) => {
    if (n++ === 0) return ok(JSON.stringify({ summary: "?", assumptions: [], question: { text: "which?", risk: "high", default: "A" } }));
    writes("ok", cwd);
    return ok(done);
  });
  s.writeSuite([1]);
  expect(s.run({ model: "other" }).lines[0]).toBe("#1 pass");
  expect(s.calls).toHaveLength(2);
  expect(s.calls[1]).toContain("Go ahead with: A");
});

test("labels a text Task by its id, not by the milliseconds of a real-shaped Run id", () => {
  const s = setup((_p, cwd) => (writes("ok", cwd), ok(done)));
  const e = { ...entry(1), runId: "20261215064901748", baseSha: s.sha, task: { id: "add-login", title: "Add login", body: "do task 1", source: "text" } };
  writeFileSync(s.suiteFile, JSON.stringify([e]));
  expect(s.run().lines[0]).toBe("add-login pass");
});
