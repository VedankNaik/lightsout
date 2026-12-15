import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { benchRun, cloneAt, type BenchEntry } from "./bench.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import type { Deps } from "./run.ts";

// Covers saving the bench results file as each replay finishes, `resume: true` (the --resume flag) in benchRun, comparing only
// with finished benches, and replacing a leftover clone. It does not cover the CLI parsing of --resume, the exact wording of
// the refusal, resuming when no unfinished file exists, or the real agent, Gate or network.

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
const ok = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s", text, stdout: "{}", stderr: "", turns: 3 });
const done = JSON.stringify({ summary: "did it", assumptions: [] });
const configHash = createHash("sha256").update('{"x":1}').digest("hex");

function setup(onAgent: (prompt: string) => void = () => {}) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const sha = git(repo, ["rev-parse", "HEAD"]);
  const home = tmp();
  const calls: string[] = [];
  const deps: Deps = {
    agent: (o) => {
      calls.push(o.prompt);
      onAgent(o.prompt);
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
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: true, merge: true, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, sealed: { run: "node {files}", mutants: 10 } } as Target;
  const suiteFile = join(tmp(), "t.bench.json");
  const configFile = join(tmp(), "t.json");
  writeFileSync(configFile, '{"x":1}');
  const writeSuite = (ns: number[]) => writeFileSync(suiteFile, JSON.stringify(ns.map((n) => ({ ...entry(n), baseSha: sha }))));
  const run = (o: { runs?: number; model?: string; now?: Date; resume?: boolean } = {}) =>
    benchRun({ name: "t", target, suiteFile, configFile, root: process.cwd(), home, deps, sleep: () => {}, ...o } as Parameters<typeof benchRun>[0]);
  const dir = join(home, "bench", "t");
  const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));
  return { repo, sha, home, calls, writeSuite, run, dir, read };
}

const T1 = new Date("2026-12-01T10:00:00Z");
const S1 = "20261201100000000";

/** Run a full bench, then turn its file into an unfinished one holding only the replays `keep` accepts. */
function unfinished(s: ReturnType<typeof setup>, now: Date, keep: (r: { runId: string; run: number }) => boolean, patch: Record<string, unknown> = {}) {
  const { file } = s.run({ now });
  const data = s.read(file);
  writeFileSync(file, JSON.stringify({ ...data, finished: false, replays: data.replays.filter(keep), ...patch }, null, 2));
  s.calls.length = 0;
  return file;
}

test("the results file exists from the start, grows after every replay, and ends finished: true", () => {
  const seen: { finished: unknown; n: number; model: unknown; config: unknown; lightsout: unknown }[] = [];
  const s = setup(() => {
    const f = join(s.dir, `${S1}.json`);
    const d = existsSync(f) ? s.read(f) : { replays: [] };
    seen.push({ finished: d.finished, n: d.replays.length, model: d.model, config: d.config, lightsout: d.lightsout });
  });
  s.writeSuite([1, 2, 3]);
  const { file, results } = s.run({ now: T1 });
  const head = git(process.cwd(), ["rev-parse", "HEAD"]);
  // while replay 1, 2, 3 is running the file already holds 0, 1, 2 results and is unfinished, with the stamps
  expect(seen.map((x) => x.n)).toEqual([0, 1, 2]);
  expect(seen.every((x) => x.finished === false && x.model === "m" && x.config === configHash && x.lightsout === head)).toBe(true);
  expect(file).toBe(join(s.dir, `${S1}.json`));
  const final = s.read(file);
  expect(final.finished).toBe(true);
  expect(final.replays.map((r: { runId: string; outcome: string }) => [r.runId, r.outcome])).toEqual([["r1", "pass"], ["r2", "pass"], ["r3", "pass"]]);
  expect((results as { finished?: boolean }).finished).toBe(true);
});

test("--resume runs only the missing Task, writes the same file, finishes it and reports all 3", () => {
  const s = setup();
  s.writeSuite([1, 2, 3]);
  const file = unfinished(s, T1, (r) => r.runId !== "r3");
  expect(s.read(file).replays).toHaveLength(2);
  const out = s.run({ resume: true, now: new Date("2026-12-05T10:00:00Z") });
  expect(s.calls).toHaveLength(1);
  expect(s.calls[0]).toContain("do task 3");
  expect(out.file).toBe(file);
  expect(readdirSync(s.dir).filter((f) => f.endsWith(".json"))).toEqual([`${S1}.json`]);
  const data = s.read(file);
  expect(data.finished).toBe(true);
  expect(data.replays.map((r: { runId: string }) => r.runId)).toEqual(["r1", "r2", "r3"]);
  expect(out.lines.slice(0, 3)).toEqual(["#1 pass", "#2 pass", "#3 pass"]);
  expect(out.lines[3]).toMatch(/^pass rate 3\/3,/);
});

test("--resume keeps recorded pass and fail results as they are and reruns an error", () => {
  const s = setup();
  s.writeSuite([1, 2, 3]);
  const file = unfinished(s, T1, (r) => r.runId !== "r3");
  const data = s.read(file);
  data.replays[0] = { ...data.replays[0], outcome: "fail", costUsd: 7, reason: "recorded fail" }; // r1 was a recorded fail: must not rerun
  data.replays[1] = { ...data.replays[1], outcome: "error", reason: "killed" }; // r2 errored: must rerun
  writeFileSync(file, JSON.stringify(data));
  const out = s.run({ resume: true, now: T1 });
  expect(s.calls.map((c) => /do task (\d)/.exec(c)![1]).sort()).toEqual(["2", "3"]);
  const after = s.read(file).replays as { runId: string; outcome: string; costUsd: number }[];
  expect(after).toHaveLength(3);
  expect(after.find((r) => r.runId === "r1")).toMatchObject({ outcome: "fail", costUsd: 7 });
  expect(after.find((r) => r.runId === "r2")?.outcome).toBe("pass");
  expect(out.lines.slice(0, 3)).toEqual(["#1 fail", "#2 pass", "#3 pass"]);
});

test("--resume with --runs 2 skips the run indexes already done", () => {
  const s = setup();
  s.writeSuite([1, 2]);
  const file = unfinished(s, T1, (r) => r.runId === "r1" && r.run === 1, { runs: 2 }); // data from a runs:1 bench, relabelled below
  const data = s.read(file);
  data.runs = 2;
  writeFileSync(file, JSON.stringify(data));
  const out = s.run({ resume: true, runs: 2, now: T1 });
  // r1 run 1 is kept; r1 run 2, r2 run 1 and r2 run 2 are run
  expect(s.calls).toHaveLength(3);
  expect(s.calls.filter((c) => c.includes("do task 1"))).toHaveLength(1);
  expect(s.calls.filter((c) => c.includes("do task 2"))).toHaveLength(2);
  const after = s.read(file).replays as { runId: string; run: number }[];
  expect(after.map((r) => `${r.runId}:${r.run}`).sort()).toEqual(["r1:1", "r1:2", "r2:1", "r2:2"]);
  expect(out.lines.slice(0, 2)).toEqual(["#1 2/2 passed", "#2 2/2 passed"]);
});

test("--resume with a different model refuses and runs nothing", () => {
  const s = setup();
  s.writeSuite([1, 2, 3]);
  const file = unfinished(s, T1, (r) => r.runId !== "r3");
  const before = readFileSync(file, "utf8");
  let message = "";
  try {
    const out = s.run({ resume: true, model: "other", now: T1 });
    message = out.lines.join("\n");
  } catch (e) {
    message = (e as Error).message;
  }
  expect(message).toMatch(/model/i);
  expect(s.calls).toHaveLength(0);
  expect(readFileSync(file, "utf8")).toBe(before);
});

test("--resume with a changed config refuses and runs nothing", () => {
  const s = setup();
  s.writeSuite([1, 2, 3]);
  const file = unfinished(s, T1, (r) => r.runId !== "r3", { config: "0".repeat(64) });
  const before = readFileSync(file, "utf8");
  let threw = false;
  try { s.run({ resume: true, now: T1 }); } catch { threw = true; }
  expect(threw).toBe(true);
  expect(s.calls).toHaveLength(0);
  expect(readFileSync(file, "utf8")).toBe(before);
});

test("--resume picks the newest unfinished file, not a finished one", () => {
  const s = setup();
  s.writeSuite([1, 2]);
  s.run({ now: T1 }); // finished
  const newer = unfinished(s, new Date("2026-12-02T10:00:00Z"), (r) => r.runId === "r1");
  s.run({ resume: true, now: new Date("2026-12-03T10:00:00Z") });
  expect(s.calls).toHaveLength(1);
  expect(s.calls[0]).toContain("do task 2");
  expect(s.read(newer).finished).toBe(true);
});

test("a later bench compares with the finished file, not with the unfinished one in between", () => {
  const s = setup();
  s.writeSuite([1, 2]);
  s.run({ now: T1 }); // finished: both pass
  const file = unfinished(s, new Date("2026-12-02T10:00:00Z"), (r) => r.runId === "r1");
  const d = s.read(file);
  d.replays[0].outcome = "fail"; // the unfinished file says #1 failed
  writeFileSync(file, JSON.stringify(d));
  const { lines } = s.run({ now: new Date("2026-12-03T10:00:00Z") });
  expect(lines.slice(0, 2)).toEqual(["#1 pass (was pass)", "#2 pass (was pass)"]);
  expect(lines[2]).toMatch(/^pass rate 2\/2,/);
});

test("with only an unfinished earlier file there is nothing to compare with", () => {
  const s = setup();
  s.writeSuite([1]);
  unfinished(s, T1, (r) => r.runId === "r1");
  const { lines } = s.run({ now: new Date("2026-12-02T10:00:00Z") });
  expect(lines[0]).toBe("#1 pass");
});

test("a clone left behind by a killed attempt is replaced, not a reason to fail", () => {
  const s = setup();
  s.writeSuite([1]);
  const clone = join(s.dir, S1, "r1-clone");
  cloneAt(s.repo, s.sha, clone); // as the killed replay left it: a git folder with branch "bench"
  writeFileSync(join(clone, "stale.txt"), "left over");
  const { lines, results } = s.run({ now: T1 });
  expect(lines[0]).toBe("#1 pass");
  expect(results.replays[0].outcome).toBe("pass");
});
