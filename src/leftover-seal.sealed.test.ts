// What these tests do not cover: a leftover that was never tracked in git (the run's own commitLeft commits it
// before the sealed check, so every case here is tracked on the branch); several sealed files at once; the
// repair-round path; killing a real process mid-verify; mutation scoring and the fresh-checkout run.
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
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
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
const sealedTest = `const fs = require("fs");\nfs.existsSync("a.txt") || process.exit(1); // sealed\n`;
const REMOVAL = "chore: remove a leftover copy of a sealed test";

/** The builder commits `leftover` at the sealed path x.test.js (or nothing when null) along with its real work a.txt. */
function run(leftover: string | null) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const bodies: string[] = [];
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), sealedTest);
        return { ...agentRun(JSON.stringify({ files: ["x.test.js"] })), sessionId: "sealer" };
      }
      writeFileSync(join(opts.cwd, "a.txt"), "a");
      if (leftover !== null) writeFileSync(join(opts.cwd, "x.test.js"), leftover);
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return agentRun(JSON.stringify({ summary: "did it", assumptions: [] }));
    },
    gate: () => ({ ok: true, output: "gate output", costUsd: 0, reason: "" }),
    deliver: (d) => (bodies.push(d.body), "https://x/pr/1"),
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (_i, ref) => ({ id: `issue-${ref}`, title: `Issue ${ref}`, body: `# Issue ${ref}`, source: `github:${ref}` }),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 1 }, sealed: { run: "node {files}", instructions: "", mutants: 0 } } as Target;
  const rec = start("t", target, "Add a thing", home, deps);
  const out = advance(rec, target, home, deps);
  const files = git(repo, ["ls-tree", "-r", "--name-only", rec.branch]).split("\n");
  return { repo, rec, out, files, saved: loadTaskRecord("t", rec.runId, home), bodies, log: git(repo, ["log", rec.branch, "--format=%s"]).split("\n") };
}

test("a leftover copy of the sealed test is deleted, not renamed to .builder.", () => {
  const s = run(sealedTest);
  expect(s.out.outcome).toBe("committed");
  expect(s.files).not.toContain("x.test.builder.js");
  expect(s.files.filter((f) => f.includes("builder"))).toEqual([]);
  expect(s.saved.renamedFiles ?? []).toEqual([]);
  expect(s.bodies[0]).not.toContain("builder");
});

test("the leftover's removal is committed, the sealed test still runs and lands once", () => {
  const s = run(sealedTest);
  expect(s.log).toContain(REMOVAL);
  expect(s.log.some((l) => l.startsWith("chore: rename"))).toBe(false);
  expect(readFileSync(join(s.rec.runDir, "sealed.log"), "utf8")).toContain("node");
  expect(s.files.filter((f) => f === "x.test.js")).toHaveLength(1);
  expect(git(s.repo, ["show", `${s.rec.branch}:x.test.js`])).toBe(sealedTest.trim());
});

test("worst wrong answer: a file at the sealed path that differs by one byte is renamed and kept, never deleted", () => {
  const near = sealedTest + "\n"; // same text plus one trailing newline: a different sha256
  const s = run(near);
  expect(s.out.outcome).toBe("committed");
  expect(s.files).toContain("x.test.builder.js");
  expect(git(s.repo, ["show", `${s.rec.branch}:x.test.builder.js`])).toBe(near.trim());
  expect(s.saved.renamedFiles).toEqual([{ from: "x.test.js", to: "x.test.builder.js" }]);
  expect(s.log).not.toContain(REMOVAL);
  expect(s.bodies[0]).toContain("`x.test.builder.js`");
});

test("a builder's unrelated file at the sealed path is renamed and its content kept", () => {
  const own = `// builder's own test\nprocess.exit(0);\n`;
  const s = run(own);
  expect(s.files).toContain("x.test.builder.js");
  expect(git(s.repo, ["show", `${s.rec.branch}:x.test.builder.js`])).toBe(own.trim());
  expect(s.saved.renamedFiles).toEqual([{ from: "x.test.js", to: "x.test.builder.js" }]);
  expect(s.log).not.toContain(REMOVAL);
});

test("control: no file at the sealed path gives no rename and no removal commit", () => {
  const s = run(null);
  expect(s.out.outcome).toBe("committed");
  expect(s.files).not.toContain("x.test.builder.js");
  expect(s.saved.renamedFiles ?? []).toEqual([]);
  expect(s.log).not.toContain(REMOVAL);
  expect(existsSync(join(s.rec.runDir, "sealed", "x.test.js"))).toBe(true);
});
