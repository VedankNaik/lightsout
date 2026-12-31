// Sealed tests for per-stage model and plugins reaching the agent calls (seal, build, review), and for `bench`.
// Not covered: the Target file's parsing (see stages-config.sealed.test.ts), repair and sync calls (they belong to the
// build stage by the same rule but are not probed), `reviews` sessions from the Target file, the plain baseline call,
// the flag `--model` of the CLI, the report text, and any non-Claude agent.
// The agent is a stub on Deps.agent that records the model and plugins each call got, told apart by its prompt and schema.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { benchRun, type BenchEntry } from "./bench.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { advance, start, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const run = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.1, sessionId: "s1", text, stdout: "{}", stderr: "" });
type Stage = { model?: string; plugins?: string[] };
type Call = { role: "seal" | "build" | "review"; model: string; plugins?: string[] };

function pipeline(stages?: Record<string, Stage>) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const calls: Call[] = [];
  const deps: Deps = {
    agent: (o) => {
      const schema = JSON.stringify(o.jsonSchema ?? {});
      if (schema.includes('"verdict"')) {
        calls.push({ role: "review", model: o.model, plugins: o.plugins });
        return run(JSON.stringify({ verdict: "approve", notes: "fine" }));
      }
      if (o.prompt.includes("acceptance tests")) {
        calls.push({ role: "seal", model: o.model, plugins: o.plugins });
        writeFileSync(join(o.cwd, "x.test.js"), `require("fs").existsSync("guard/core.txt") || process.exit(1)`);
        return run(JSON.stringify({ files: ["x.test.js"] }));
      }
      calls.push({ role: "build", model: o.model, plugins: o.plugins });
      mkdirSync(dirname(join(o.cwd, "guard/core.txt")), { recursive: true });
      writeFileSync(join(o.cwd, "guard/core.txt"), "x\n");
      git(o.cwd, ["add", "-A"]);
      git(o.cwd, ["commit", "-q", "-m", "work"]);
      return run(JSON.stringify({ summary: "did it", assumptions: [] }));
    },
    gate: () => ({ ok: true, output: "green", costUsd: 0, reason: "" }),
    deliver: () => "https://x/pr/1",
    merge: () => undefined,
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: true, hold: ["guard/core.txt"], sealed: { run: "node {files}" }, notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "top-model", plugins: ["top-plugin"], ...(stages ? { stages } : {}), caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 } } as unknown as Target;
  const rec = start("t", target, "Add a thing", home, deps);
  rec.task.source = "github:5";
  advance(rec, target, home, deps);
  return calls;
}
const by = (calls: Call[], role: Call["role"]) => calls.filter((c) => c.role === role);

test("each stage's own model and plugins reach its agent calls: the reviewer differs from the builder", () => {
  const calls = pipeline({
    seal: { model: "seal-model", plugins: ["seal-plugin"] },
    build: { model: "build-model", plugins: ["build-plugin"] },
    review: { model: "review-model", plugins: ["review-plugin"] },
  });
  expect(by(calls, "seal")).toEqual([{ role: "seal", model: "seal-model", plugins: ["seal-plugin"] }]);
  expect(by(calls, "build")).toEqual([{ role: "build", model: "build-model", plugins: ["build-plugin"] }]);
  expect(by(calls, "review")).toEqual([{ role: "review", model: "review-model", plugins: ["review-plugin"] }]);
});

test("a stage that sets only a model keeps the Target's plugins, and one that sets only plugins keeps the model; other stages are untouched", () => {
  const calls = pipeline({ review: { model: "review-model" }, seal: { plugins: ["seal-plugin"] } });
  expect(by(calls, "review")[0]).toMatchObject({ model: "review-model", plugins: ["top-plugin"] });
  expect(by(calls, "seal")[0]).toMatchObject({ model: "top-model", plugins: ["seal-plugin"] });
  expect(by(calls, "build")[0]).toMatchObject({ model: "top-model", plugins: ["top-plugin"] });
});

test("an explicit empty plugin list for a stage means no plugins there, while the builder keeps the Target's", () => {
  const calls = pipeline({ review: { plugins: [] } });
  expect(by(calls, "review")[0].plugins).toEqual([]);
  expect(by(calls, "build")[0].plugins).toEqual(["top-plugin"]);
});

test("clean control: a Target without stages sends its model and plugins to every call, as now", () => {
  const calls = pipeline();
  expect(calls.map((c) => c.role).sort()).toEqual(["build", "review", "seal"]);
  for (const c of calls) expect(c).toMatchObject({ model: "top-model", plugins: ["top-plugin"] });
});

test("bench replays use the build stage's model and plugins, so two Target files can be compared", () => {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const sha = git(repo, ["rev-parse", "HEAD"]);
  const home = tmp();
  const check = `process.exit(require("fs").existsSync("a.txt") ? 0 : 1)`;
  const entry: BenchEntry = { runId: "r1", task: { id: "1", title: "T", body: "do 1", source: "github:1" }, baseSha: sha, sealed: [{ path: "c.check.js", sha256: createHash("sha256").update(check).digest("hex"), content: check }] };
  const suiteFile = join(tmp(), "t.bench.json");
  writeFileSync(suiteFile, JSON.stringify([entry]));
  const configFile = join(tmp(), "t.json");
  writeFileSync(configFile, "{}");
  const seen: { model: string; plugins?: string[] }[] = [];
  const deps = {
    agent: (o) => {
      seen.push({ model: o.model, plugins: o.plugins });
      writeFileSync(join(o.cwd, "a.txt"), "ok");
      git(o.cwd, ["add", "-A"]);
      git(o.cwd, ["commit", "-q", "-m", "work"]);
      return run(JSON.stringify({ summary: "did it", assumptions: [] }));
    },
    gate: () => ({ ok: true, output: "g", costUsd: 0, reason: "" }),
    deliver: () => { throw new Error("no"); },
    merge: () => { throw new Error("no"); },
    post: () => { throw new Error("no"); },
    comments: () => [],
    ping: async () => [],
    load: () => { throw new Error("no"); },
    issues: () => [],
    issueState: () => "CLOSED",
  } as Deps;
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: true, merge: true, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "top-model", plugins: ["top-plugin"], stages: { build: { model: "build-model", plugins: ["build-plugin"] } }, caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, sealed: { run: "node {files}", mutants: 0 } } as unknown as Target;
  const { lines } = benchRun({ name: "t", target, suiteFile, configFile, root: process.cwd(), home, deps });
  expect(lines[0]).toBe("#1 pass");
  expect(seen.length).toBeGreaterThan(0);
  for (const s of seen) expect(s).toEqual({ model: "build-model", plugins: ["build-plugin"] });
});
