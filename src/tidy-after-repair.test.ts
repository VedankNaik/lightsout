// What these tests do not cover: the repair rounds inside gateWithRepairs itself (the Gate-failed path, which
// commitLeft already commits after), the sync-with-base repair, and the fresh-checkout repair round. They cover
// the sealed-test repair round in the verify stage, where the agent's commit is followed by a tidy that nothing
// commits, plus the line endings of README.md and src/cli.ts on this repository's index.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { gateWithRepairs } from "./gate.ts";
import { git } from "./git.ts";
import { advance, start, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
const bom = "\ufeff";
const sealedTest = `const fs = require("fs");\nfs.existsSync("fixed") || process.exit(1); // sealed\n`;

/** Base has lf.txt (LF) and crlf.txt (CRLF). The build edits lf.txt with LF; the sealed test fails until a repair round, which rewrites the files with CRLF. */
function run(repairLf: string) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["config", "core.autocrlf", "false"]);
  writeFileSync(join(repo, "lf.txt"), "a\nb\n");
  writeFileSync(join(repo, "crlf.txt"), "a\r\nb\r\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "one"]);
  const home = tmp();
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("lightsout ran sealed acceptance tests")) {
        writeFileSync(join(opts.cwd, "lf.txt"), repairLf.replaceAll("\n", "\r\n"));
        writeFileSync(join(opts.cwd, "crlf.txt"), "a\r\nb\r\nc\r\n");
        writeFileSync(join(opts.cwd, "fixed"), "1");
        git(opts.cwd, ["add", "-A"]);
        git(opts.cwd, ["commit", "-q", "-m", "repair"]);
        return agentRun(JSON.stringify({ summary: "fixed", assumptions: [] }));
      }
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), sealedTest);
        return { ...agentRun(JSON.stringify({ files: ["x.test.js"] })), sessionId: "sealer" };
      }
      writeFileSync(join(opts.cwd, "lf.txt"), "a\nb\nc\n");
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return agentRun(JSON.stringify({ summary: "did it", assumptions: [] }));
    },
    gate: gateWithRepairs,
    deliver: () => "https://x/pr/1",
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
  advance(rec, target, home, deps);
  const show = (f: string) => git(repo, ["show", `${rec.branch}:${f}`]);
  return { repo, rec, show };
}

test("a sealed-test repair round that commits an LF file as CRLF delivers LF", () => {
  const r = run("a\nb\nc\nd\n");
  expect(r.rec.state).toBe("done");
  expect(git(r.repo, ["ls-tree", "-r", "--name-only", r.rec.branch])).toContain("fixed"); // the repair did land
  expect(r.show("lf.txt")).toBe("a\nb\nc\nd");
  expect(r.show("lf.txt")).not.toContain("\r");
});

test("a leading BOM added in a repair round is not delivered", () => {
  const r = run(`${bom}a\nb\nc\nd\n`);
  const raw = execFileSync("git", ["show", `${r.rec.branch}:lf.txt`], { cwd: r.repo });
  expect([...raw.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
  expect(raw.toString("latin1")).toBe("a\nb\nc\nd\n");
});

test("control: a file that was CRLF at base keeps CRLF", () => {
  const r = run("a\nb\nc\nd\n");
  expect(r.show("crlf.txt")).toBe("a\r\nb\r\nc");
});

test("README.md and src/cli.ts are LF in the index", () => {
  const eol = git(process.cwd(), ["ls-files", "--eol", "README.md", "src/cli.ts"]);
  expect(eol).not.toContain("i/crlf");
  expect(eol.split("\n").filter((l) => l.startsWith("i/lf")).length).toBe(2);
});
