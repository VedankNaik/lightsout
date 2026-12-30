// What these tests do not cover: the new function's name, signature or export (the Task does not fix them), so the
// checks read src/run.ts and look at which top-level function holds the sealed-loop code; the repair-round, hash-mismatch
// and rename paths run through advance (see the other *.sealed.test.ts files); the fresh check and mutation testing.
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { advance, start, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const src = readFileSync(new URL("./run.ts", import.meta.url), "utf8");

/** Top-level function bodies (declared at column 0, closed by a `}` at column 0). */
function topLevel(): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  const re = /^(?:export )?(?:async )?function (\w+)[\s\S]*?^\}$/gm;
  for (let m = re.exec(src); m; m = re.exec(src)) out.push({ name: m[1], text: m[0] });
  return out;
}
const advanceText = () => topLevel().find((f) => f.name === "advance")!.text;
const holders = (needle: string) => topLevel().filter((f) => f.name !== "advance" && f.text.includes(needle)).map((f) => f.name);

test("advance's verify branch no longer holds the sealed copy/check/remove loop", () => {
  const a = advanceText();
  expect(a).not.toContain("const check = ");
  expect(a).not.toContain("const remove = ");
  expect(a).not.toContain("sealed tests still failing after the repair rounds");
  expect(a).not.toContain("sealed file changed since sealing");
});

test("one other top-level function holds the whole loop: copy, hash check, run, remove, repair prompt, stop reasons", () => {
  const needles = [
    "sealed file changed since sealing",
    "sealed tests still failing after the repair rounds",
    "remove a leftover copy of a sealed test",
    "rename the build's file at a sealed test's path",
    "lightsout ran sealed acceptance tests after you finished",
  ];
  const found = needles.map((n) => holders(n));
  expect(found.every((h) => h.length === 1)).toBe(true);
  expect(new Set(found.map((h) => h[0])).size).toBe(1); // all in the same function, not scattered
});

test("worst wrong answer: the loop moved but advance's verify branch still carries its own copy of it", () => {
  // Each stop reason must exist exactly once in the file: a copy-paste leaves two.
  for (const s of ["sealed tests still failing after the repair rounds", "sealed file changed since sealing:", "sealed repair round"]) {
    expect(src.split(s).length - 1).toBe(1);
  }
  expect(holders("sealed repair round")).toHaveLength(1);
});

test("advance's verify branch calls the new function and stops on a non-empty reason", () => {
  const name = holders("sealed tests still failing after the repair rounds")[0];
  expect(name).toBeTruthy();
  expect(advanceText()).toMatch(new RegExp(`\\b${name}\\(`));
  expect(advanceText()).toMatch(/stop\(\w+\)/);
});

test("the sealed loop is not one of the existing helpers (seal, syncWithBase) and takes the run's state as parameters", () => {
  const name = holders("sealed tests still failing after the repair rounds")[0];
  expect(["seal", "syncWithBase", "reviewHeld"]).not.toContain(name);
  const f = topLevel().find((t) => t.name === name)!;
  expect(f.text.split("\n")[0]).toMatch(/\): string \{$/); // returns the stop reason, or ""
});

// Controls: behaviour must stay the same through advance.
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
function drive(sealedPasses: boolean) {
  const repo = mkdtempSync(join(tmpdir(), "lightsout-"));
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = mkdtempSync(join(tmpdir(), "lightsout-"));
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), `require("fs").existsSync("a.txt") || process.exit(1);\n`);
        return { ...agentRun(JSON.stringify({ files: ["x.test.js"] })), sessionId: "sealer" };
      }
      if (sealedPasses) writeFileSync(join(opts.cwd, "a.txt"), "a");
      else writeFileSync(join(opts.cwd, "b.txt"), "b");
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return agentRun(JSON.stringify({ summary: "did it", assumptions: [] }));
    },
    gate: () => ({ ok: true, output: "gate output", costUsd: 0, reason: "" }),
    deliver: () => "https://x/pr/1",
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (_i, ref) => ({ id: `issue-${ref}`, title: `Issue ${ref}`, body: `# Issue ${ref}`, source: `github:${ref}` }),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, sealed: { run: "node {files}", instructions: "", mutants: 0 } } as Target;
  const rec = start("t", target, "Add a thing", home, deps);
  const out = advance(rec, target, home, deps);
  return { out, rec, files: git(repo, ["ls-tree", "-r", "--name-only", rec.branch]).split("\n") };
}

test("control: passing sealed tests commit, and the sealed file lands once", () => {
  const s = drive(true);
  expect(s.out.outcome).toBe("committed");
  expect(s.files.filter((f) => f === "x.test.js")).toHaveLength(1);
});

test("control: failing sealed tests with no repair rounds stop with the exact reason and leave no sealed file on the branch", () => {
  const s = drive(false);
  expect(s.out.outcome).toBe("failed");
  expect(s.out.reason).toBe("sealed tests still failing after the repair rounds");
  expect(s.files).not.toContain("x.test.js");
});
