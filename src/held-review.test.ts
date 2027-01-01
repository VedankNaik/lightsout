import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { humanOnlyFiles } from "./hold.ts";
import { loadTask } from "./intake.ts";
import { advance, start, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const run = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
const SUMMARY = "BUILDER-SUMMARY-XYZ";

function ship(files: string[], review: (prompt: string) => AgentRun, hold: string[] = []) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const merges: string[] = [];
  const posts: string[] = [];
  const reviews: { prompt: string; cwd: string; resume?: string }[] = [];
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), `require("fs").existsSync(${JSON.stringify(files[0])}) || process.exit(1)`);
        return run(JSON.stringify({ files: ["x.test.js"] }));
      }
      if (opts.prompt.includes("reviewing a pull request")) {
        reviews.push({ prompt: opts.prompt, cwd: opts.cwd, resume: opts.resume });
        return review(opts.prompt);
      }
      for (const f of files) {
        mkdirSync(dirname(join(opts.cwd, f)), { recursive: true });
        writeFileSync(join(opts.cwd, f), "{}");
      }
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return run(JSON.stringify({ summary: SUMMARY, assumptions: [] }));
    },
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }),
    deliver: () => "https://x/pr/1",
    merge: (_r, url) => void merges.push(url),
    post: (_c, source, text, id) => {
      posts.push(`${source}: ${text}`);
      return id ?? "99";
    },
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: true, hold, sealed: { run: "node {files}" }, notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, stallMinutes: 15, repairRounds: 0 } } as unknown as Target;
  const rec = start("t", target, "Add a thing", home, deps);
  rec.task.source = "github:5";
  const out = advance(rec, target, home, deps);
  return { out, merges, posts, reviews };
}

const approve = () => run(JSON.stringify({ verdict: "approve", notes: "looks right" }));

test("approve: a held config PR merges and the PR gets the hold reason and notes", () => {
  const s = ship(["vitest.config.ts"], approve);
  expect(s.reviews).toHaveLength(1);
  expect(s.merges).toEqual(["https://x/pr/1"]);
  expect(s.out).toMatchObject({ state: "done", merged: true, heldReview: { verdict: "approve", notes: "looks right" } });
  expect(s.out.mergeHeld).toBeUndefined();
  const c = s.posts.find((p) => p.startsWith("github:1:"))!;
  expect(c).toContain("touches test or build config: vitest.config.ts");
  expect(c).toContain("looks right");
});

test("concerns keep the PR held and post the notes", () => {
  const c = ship(["held.json"], () => run(JSON.stringify({ verdict: "concerns", notes: "drops a check" })), ["held.json"]);
  expect(c.merges).toEqual([]);
  expect(c.out).toMatchObject({ state: "done", mergeHeld: "touches safety-critical files: held.json", heldReview: { verdict: "concerns" } });
  expect(c.posts.some((p) => p.startsWith("github:1:") && p.includes("drops a check"))).toBe(true);
});

const bad: [string, AgentRun][] = [["invalid JSON", run("not json")], ["a bad verdict", run(JSON.stringify({ verdict: "maybe", notes: "" }))], ["a failed call", { ...run(""), ok: false, reason: "boom" }]];
test.each(bad)("%s keeps the PR held", (_n, r) => {
  const s = ship(["package.json"], () => r);
  expect(s.reviews).toHaveLength(1);
  expect(s.merges).toEqual([]);
  expect(s.out).toMatchObject({ state: "done", mergeHeld: "touches dependencies: package.json" });
  expect(s.out.heldReview).toBeUndefined();
});

test.each([".github/workflows/ci.yml", ".claude/settings.json"])("human only: %s with a dependency file gets no reviewer", (f) => {
  const s = ship(["package.json", f], approve);
  expect(s.reviews).toEqual([]);
  expect(s.merges).toEqual([]);
  expect(s.out.mergeHeld).toMatch(/^touches /);
});

test("humanOnlyFiles looks at every file", () => {
  expect(humanOnlyFiles([{ status: "M", path: "package.json" }, { status: "M", path: "sub/CLAUDE.md" }])).toEqual(["sub/CLAUDE.md"]);
  expect(humanOnlyFiles([{ status: "M", path: "package.json" }])).toEqual([]);
});

test("the reviewer prompt has the Task and the diff, not the builder's summary; it is a fresh call", () => {
  const s = ship(["vitest.config.ts"], approve);
  const r = s.reviews[0]!;
  expect(r.prompt).toContain("Add a thing");
  expect(r.prompt).toContain("diff --git a/vitest.config.ts");
  expect(r.prompt).not.toContain(SUMMARY);
  expect(r.resume).toBeUndefined();
});

