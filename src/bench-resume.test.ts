import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { benchRun, type BenchEntry } from "./bench.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import type { Deps } from "./run.ts";

// Covers write-as-you-go results, --resume, comparing only with finished benches and leftover clones.

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const check = `process.exit(require("fs").existsSync("a.txt") ? 0 : 1)`;
const ok = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s", text, stdout: "{}", stderr: "", turns: 1 });
const done = JSON.stringify({ summary: "did it", assumptions: [] });

function setup() {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const sha = git(repo, ["rev-parse", "HEAD"]);
  const home = tmp();
  const calls: string[] = [];
  const deps: Deps = {
    agent: (o) => {
      calls.push(o.prompt);
      writeFileSync(join(o.cwd, "a.txt"), "ok");
      git(o.cwd, ["add", "-A"]);
      git(o.cwd, ["commit", "-q", "-m", "work"]);
      return ok(done);
    },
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
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: true, merge: true, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, stallMinutes: 15, repairRounds: 0 }, sealed: { run: "node {files}", mutants: 10 } } as Target;
  const suiteFile = join(tmp(), "t.bench.json");
  const configFile = join(tmp(), "t.json");
  writeFileSync(configFile, "{}");
  const entries: BenchEntry[] = [1, 2, 3].map((n) => ({
    runId: `r${n}`,
    task: { id: `${n}`, title: `Task ${n}`, body: `do task ${n}`, source: `github:${n}` },
    baseSha: sha,
    sealed: [{ path: "c.check.js", sha256: createHash("sha256").update(check).digest("hex"), content: check }],
  }));
  writeFileSync(suiteFile, JSON.stringify(entries));
  const run = (o: { model?: string; resume?: boolean; now?: Date } = {}) => benchRun({ name: "t", target, suiteFile, configFile, root: process.cwd(), home, deps, ...o });
  return { home, calls, run };
}

const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const kill = (file: string, keep: number) => {
  const r = read(file);
  r.finished = false;
  r.replays = r.replays.slice(0, keep);
  writeFileSync(file, JSON.stringify(r));
};

test("a full bench is finished: true", () => {
  const s = setup();
  expect(read(s.run().file).finished).toBe(true);
});

test("--resume runs only the missing Task, keeps the file and reports all", () => {
  const s = setup();
  const first = s.run({ now: new Date("2026-12-01T10:00:00Z") });
  kill(first.file, 2);
  s.calls.length = 0;
  const { file, lines } = s.run({ resume: true, now: new Date("2026-12-05T10:00:00Z") });
  expect(file).toBe(first.file);
  expect(s.calls).toHaveLength(1);
  expect(s.calls[0]).toContain("do task 3");
  expect(lines.slice(0, 3)).toEqual(["#1 pass", "#2 pass", "#3 pass"]);
  const saved = read(file);
  expect(saved.finished).toBe(true);
  expect(saved.replays.map((r: { runId: string }) => r.runId)).toEqual(["r1", "r2", "r3"]);
});

test("--resume with another model refuses and runs nothing", () => {
  const s = setup();
  const first = s.run({ now: new Date("2026-12-01T10:00:00Z") });
  kill(first.file, 2);
  s.calls.length = 0;
  expect(() => s.run({ resume: true, model: "other" })).toThrow(/model/);
  expect(s.calls).toHaveLength(0);
  expect(read(first.file).finished).toBe(false);
});

test("--resume without an unfinished file refuses", () => {
  const s = setup();
  s.run({ now: new Date("2026-12-01T10:00:00Z") });
  expect(() => s.run({ resume: true })).toThrow(/no unfinished bench/);
});

test("a later bench compares with the newest finished file, not an unfinished one", () => {
  const s = setup();
  s.run({ now: new Date("2026-12-01T10:00:00Z") });
  const second = s.run({ now: new Date("2026-12-02T10:00:00Z") });
  const r = read(second.file);
  r.finished = false;
  r.replays = [{ ...r.replays[0], outcome: "fail" }];
  writeFileSync(second.file, JSON.stringify(r));
  expect(s.run({ now: new Date("2026-12-03T10:00:00Z") }).lines[0]).toBe("#1 pass (was pass)");
  s.run({ resume: true, now: new Date("2026-12-09T10:00:00Z") });
  expect(s.run({ now: new Date("2026-12-10T10:00:00Z") }).lines[0]).toBe("#1 pass (was pass)");
});
test("a leftover clone folder is replaced", () => {
  const s = setup();
  const clone = join(s.home, "bench", "t", "20261201100000000", "r1-clone");
  mkdirSync(clone, { recursive: true });
  writeFileSync(join(clone, "junk.txt"), "x");
  expect(s.run({ now: new Date("2026-12-01T10:00:00Z") }).lines[0]).toBe("#1 pass");
  expect(existsSync(clone)).toBe(false);
});

