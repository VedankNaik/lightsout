// What these tests do not cover: the marker's format or where it sits in the stored file (they read the stored file
// back and copy it whole), the wording of the flag beyond naming the sealed tests, a builder that reads the tests
// through a path other than the stored copy (e.g. a sealer's scratch worktree), the PR body text, shrinking the repair
// round's output (the Task only says "consider"), and real agent tool-call transcripts (stdout is a stand-in string).
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { advance, start, type Deps } from "./run.ts";
import { loadTaskRecord } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const agentRun = (text: string, stdout = "{}"): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout, stderr: "" });
// Needs a.txt, and b.txt when `second` is on; a failure throws from a line that is not the last one in the file.
const sealedTest = `const fs = require("fs");
if (!fs.existsSync("a.txt")) {
  throw new Error("a.txt is missing");
}
if (!fs.existsSync("b.txt")) {
  throw new Error("b.txt is missing");
}
`;

type Mode = "normal" | "text" | "stdout" | "diff" | "repair";

function run(mode: Mode) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const merges: string[] = [];
  let rec: ReturnType<typeof start>;
  const stored = () => readFileSync(join(rec.runDir, "sealed", "x.test.js"), "utf8");
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("acceptance tests") && !opts.resume) {
        writeFileSync(join(opts.cwd, "x.test.js"), sealedTest);
        return { ...agentRun(JSON.stringify({ files: ["x.test.js"] })), sessionId: "sealer" };
      }
      const repairing = opts.prompt.includes("lightsout ran sealed acceptance tests");
      writeFileSync(join(opts.cwd, "a.txt"), "a");
      if (mode !== "repair" || repairing) writeFileSync(join(opts.cwd, "b.txt"), "b");
      let summary = "added a.txt and b.txt";
      let stdout = "{}";
      if (mode === "text") summary = `I looked at the tests first:\n${stored()}`;
      if (mode === "stdout") stdout = JSON.stringify({ type: "tool_result", content: stored() });
      if (mode === "diff") writeFileSync(join(opts.cwd, "NOTES.md"), `copied for reference:\n${stored()}`);
      // A repair round that repeats what lightsout told it (the failing output) is ordinary, not a read of the tests.
      if (repairing) summary = `fixed after this report:\n${opts.prompt}`;
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return agentRun(JSON.stringify({ summary, assumptions: [] }), stdout);
    },
    gate: () => ({ ok: true, output: "gate output", costUsd: 0, reason: "" }),
    deliver: () => "https://x/pr/1",
    merge: (_r, url) => void merges.push(url),
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (_i, ref) => ({ id: `issue-${ref}`, title: `Issue ${ref}`, body: `# Issue ${ref}`, source: `github:${ref}` }),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: true, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 1 }, sealed: { run: "node {files}", instructions: "", mutants: 0 } } as Target;
  rec = start("t", target, "Add a thing", home, deps);
  advance(rec, target, home, deps);
  return { merges, saved: loadTaskRecord("t", rec.runId, home), rec };
}

for (const mode of ["text", "stdout", "diff"] as const) {
  test(`a build that copies the stored sealed file into its ${mode === "text" ? "output" : mode === "stdout" ? "tool calls" : "diff"} is flagged and held from auto-merge`, () => {
    const s = run(mode);
    expect(s.saved.mergeHeld).toBeTruthy();
    expect(s.saved.mergeHeld).toMatch(/seal/i);
    expect(s.merges).toEqual([]);
  });
}

test("control: a normal build is not flagged and auto-merges", () => {
  const s = run("normal");
  expect(s.saved.mergeHeld).toBeUndefined();
  expect(s.merges).toEqual(["https://x/pr/1"]);
});

test("worst wrong answer: a build with a sealed repair round, whose summary repeats the failure report, is not flagged and still merges", () => {
  const s = run("repair");
  expect(s.saved.mergeHeld).toBeUndefined();
  expect(s.merges).toEqual(["https://x/pr/1"]);
});
