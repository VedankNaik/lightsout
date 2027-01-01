import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { benchRun, type BenchEntry } from "./bench.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import type { Deps } from "./run.ts";

// Covers how bench labels each suite entry in its report lines when the Run id is a real timestamp
// (YYYYMMDDHHMMSSmmm). It does not cover the pass/fail outcome, pass rate, cost, "was" comparisons,
// the number-finding rules for ids or titles beyond one `#N` control, or any real agent, Gate or network.

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const agentRun: AgentRun = { ok: true, reason: "", costUsd: 0, sessionId: "s", text: JSON.stringify({ summary: "x", assumptions: [] }), stdout: "{}", stderr: "", turns: 1 };

function labelsFor(entries: Array<Pick<BenchEntry, "runId" | "task">>): string[] {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const sha = git(repo, ["rev-parse", "HEAD"]);
  const deps: Deps = {
    agent: () => agentRun,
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
  const check = "process.exit(1)";
  writeFileSync(suiteFile, JSON.stringify(entries.map((e) => ({ ...e, baseSha: sha, sealed: [{ path: "c.check.js", sha256: createHash("sha256").update(check).digest("hex"), content: check }] }))));
  const { lines } = benchRun({ name: "t", target, suiteFile, configFile, root: process.cwd(), home: tmp(), deps, now: new Date("2026-12-31T10:00:00Z") });
  return lines.slice(0, entries.length);
}

const task = (id: string, source: string, title = "Some work") => ({ id, title, body: "do it", source });

test("a text Task with a real-shaped Run id is labelled by its id, not by the Run id's milliseconds", () => {
  const [line] = labelsFor([{ runId: "20261215064901748", task: task("tidy-parser", "text") }]);
  expect(line).toMatch(/^tidy-parser /);
  expect(line).not.toContain("#748");
});

test("a Task with no id and no number is labelled by its whole Run id", () => {
  const [line] = labelsFor([{ runId: "20261215064901748", task: task("", "text") }]);
  expect(line).toMatch(/^20261215064901748 /);
  expect(line).not.toContain("#748");
});

test("control: an issue Task is still labelled by the number in its source, even with a real Run id", () => {
  const lines = labelsFor([
    { runId: "20261215064901748", task: task("93", "github:93") },
    { runId: "20261215064902005", task: task("fix-login", "github:204") },
  ]);
  expect(lines[0]).toMatch(/^#93 /);
  expect(lines[1]).toMatch(/^#204 /);
});
