// ADR 0016: a held PR gets a separate agent review, except CI and agent instructions.
// Not covered: the exact wording of the reviewer prompt or of the PR comments, the JSON schema's full shape,
// the real gh/claude calls, Azure PRs, Targets with merge off, the ping text, and how the scratch checkout is cleaned up.
// The review comment is observed through Deps.post (every text the run posts, whatever its source), and the merge through Deps.merge.
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { advance, start, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const run = (text: string, costUsd = 0.5): AgentRun => ({ ok: true, reason: "", costUsd, sessionId: "s1", text, stdout: "{}", stderr: "" });
const SUMMARY = "BUILDER-SUMMARY-XYZZY";
const ASSUMED = "BUILDER-ASSUMPTION-PLUGH";
const NOTES = "Reviewer notes: the guard change is a pure addition, REVIEW-NOTES-42.";

type Reviewer = (cwd: string) => AgentRun;
type Setup = { files: string[]; reviewer?: Reviewer; hold?: string[]; moveBase?: boolean };

function setup(o: Setup) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const merges: string[] = [];
  const events: string[] = [];
  const posts: string[] = [];
  const reviewerCalls: { prompt: string; cwd: string; resume?: string; model: string; plugins?: string[]; headThere: string; detached: boolean; existed: boolean }[] = [];
  let otherCost = 0;
  const deps: Deps = {
    agent: (opts) => {
      const schema = JSON.stringify(opts.jsonSchema ?? {});
      if (schema.includes('"verdict"')) {
        reviewerCalls.push({
          prompt: opts.prompt, cwd: opts.cwd, resume: opts.resume, model: opts.model, plugins: opts.plugins,
          existed: existsSync(opts.cwd),
          headThere: existsSync(opts.cwd) ? git(opts.cwd, ["rev-parse", "HEAD"]).trim() : "",
          detached: existsSync(opts.cwd) ? (() => { try { git(opts.cwd, ["symbolic-ref", "-q", "HEAD"]); return false; } catch { return true; } })() : false,
        });
        events.push("review");
        return (o.reviewer ?? (() => run(JSON.stringify({ verdict: "approve", notes: NOTES }), 0.7)))(opts.cwd);
      }
      otherCost += 0.5;
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), `require("fs").existsSync(${JSON.stringify(o.files[0])}) || process.exit(1)`);
        return run(JSON.stringify({ files: ["x.test.js"] }));
      }
      for (const f of o.files) {
        mkdirSync(dirname(join(opts.cwd, f)), { recursive: true });
        writeFileSync(join(opts.cwd, f), f.endsWith(".json") ? "{}\n" : "export const FEATURE_MARK = 1;\n");
      }
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return run(JSON.stringify({ summary: SUMMARY, assumptions: [{ point: "p", assumed: ASSUMED, why: "w", risk: "low" }] }));
    },
    gate: () => {
      if (o.moveBase) git(repo, ["commit", "-q", "--allow-empty", "-m", "moved"]);
      return { ok: true, output: "GATE-TAIL-MARKER all green", costUsd: 0, reason: "" };
    },
    deliver: () => "https://x/pr/1",
    merge: (_r, url) => (events.push("merge"), void merges.push(url)),
    post: (_c, _s, text, id) => (events.push("post"), posts.push(text), id ?? "99"),
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: true, hold: o.hold ?? [], sealed: { run: "node {files}" }, notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "the-model", plugins: ["the-plugin"], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 } } as unknown as Target;
  const rec = start("t", target, "Add a thing", home, deps);
  rec.task.source = "github:5";
  const out = advance(rec, target, home, deps) as typeof rec & { heldReview?: { verdict: string; notes: string } };
  return { out, merges, events, posts, reviewerCalls, otherCost, repo };
}

test("approve: a safety-critical PR merges, with the review and the hold reason on the PR before the merge", () => {
  const s = setup({ files: ["guard/core.txt"], hold: ["guard/core.txt"] });
  expect(s.reviewerCalls).toHaveLength(1);
  expect(s.out.state).toBe("done");
  expect(s.out.merged).toBe(true);
  expect(s.merges).toEqual(["https://x/pr/1"]);
  expect(s.out.heldReview).toEqual({ verdict: "approve", notes: NOTES });
  const comment = s.posts.find((p) => p.includes("REVIEW-NOTES-42"));
  expect(comment).toBeDefined();
  expect(comment).toContain("touches safety-critical files: guard/core.txt");
  const lastPostBeforeMerge = s.events.slice(0, s.events.indexOf("merge")).includes("post");
  expect(lastPostBeforeMerge).toBe(true);
  expect(s.events.indexOf("review")).toBeLessThan(s.events.indexOf("merge"));
});

test("approve: dependency and test-config files merge too", () => {
  const s = setup({ files: ["package.json", "vitest.config.ts"] });
  expect(s.reviewerCalls).toHaveLength(1);
  expect(s.merges).toEqual(["https://x/pr/1"]);
  expect(s.posts.some((p) => p.includes("touches dependencies: package.json") && p.includes("REVIEW-NOTES-42"))).toBe(true);
});

test("clean control: a PR with no hold merges with no reviewer call", () => {
  const s = setup({ files: ["src/feature.ts"] });
  expect(s.reviewerCalls).toHaveLength(0);
  expect(s.out.merged).toBe(true);
  expect(s.merges).toEqual(["https://x/pr/1"]);
  expect(s.out.heldReview).toBeUndefined();
});

test("concerns: the PR stays held and the notes are posted", () => {
  const concerns = "Concerns: this loosens the guard, CONCERN-NOTES-77.";
  const s = setup({ files: ["guard/core.txt"], hold: ["guard/core.txt"], reviewer: () => run(JSON.stringify({ verdict: "concerns", notes: concerns })) });
  expect(s.reviewerCalls).toHaveLength(1);
  expect(s.out).toMatchObject({ state: "done", pr: "https://x/pr/1", mergeHeld: "touches safety-critical files: guard/core.txt" });
  expect(s.out.merged).toBeUndefined();
  expect(s.merges).toEqual([]);
  expect(s.posts.some((p) => p.includes("CONCERN-NOTES-77"))).toBe(true);
});

test.each([
  ["not json at all", () => run("I think it is fine")],
  ["an unknown verdict", () => run(JSON.stringify({ verdict: "maybe", notes: "hm" }))],
  ["a missing verdict", () => run(JSON.stringify({ notes: "looks fine to me" }))],
  ["a failed agent call", () => ({ ...run(""), ok: false, reason: "boom" })],
])("%s: the PR stays held and nothing merges", (_name, reviewer) => {
  const s = setup({ files: ["guard/core.txt"], hold: ["guard/core.txt"], reviewer: reviewer as Reviewer });
  expect(s.reviewerCalls).toHaveLength(1);
  expect(s.out).toMatchObject({ state: "done", mergeHeld: "touches safety-critical files: guard/core.txt" });
  expect(s.out.merged).toBeUndefined();
  expect(s.out.heldReview).toBeUndefined();
  expect(s.merges).toEqual([]);
});

test.each([
  [[".github/workflows/ci.yml", "package.json"]],
  [[".claude/settings.json", "package.json"]],
  [["package.json", "CLAUDE.md"]],
  [["vitest.config.ts", "azure-pipelines.yml"]],
  [["sub/AGENTS.md"]],
])("human-only: %j gets no reviewer call and stays held", (files) => {
  const s = setup({ files });
  expect(s.reviewerCalls).toHaveLength(0);
  expect(s.out.state).toBe("done");
  expect(s.out.mergeHeld).toBeTruthy();
  expect(s.out.merged).toBeUndefined();
  expect(s.merges).toEqual([]);
});

test("sync holds: a base that keeps moving gets no reviewer call, even when the files would be reviewable", () => {
  const s = setup({ files: ["package.json"], moveBase: true });
  expect(s.reviewerCalls).toHaveLength(0);
  expect(s.out.mergeHeld).toBe("base kept moving during verify");
  expect(s.merges).toEqual([]);
});

test("clean context: the prompt has the Task, the hold reason, the diff and the Gate tail, and not the builder's words", () => {
  const s = setup({ files: ["guard/core.txt"], hold: ["guard/core.txt"] });
  const c = s.reviewerCalls[0];
  expect(c.prompt).toContain("Add a thing");
  expect(c.prompt).toContain("touches safety-critical files: guard/core.txt");
  expect(c.prompt).toContain("guard/core.txt");
  expect(c.prompt).toContain("+export const FEATURE_MARK = 1;");
  expect(c.prompt).toContain("GATE-TAIL-MARKER");
  expect(c.prompt).not.toContain(SUMMARY);
  expect(c.prompt).not.toContain(ASSUMED);
  expect(c.resume).toBeUndefined();
});

test("clean context: the reviewer runs with the Target's model and plugins in a detached checkout of the PR head", () => {
  const s = setup({ files: ["guard/core.txt"], hold: ["guard/core.txt"] });
  const c = s.reviewerCalls[0];
  expect(c.model).toBe("the-model");
  expect(c.plugins).toEqual(["the-plugin"]);
  expect(c.existed).toBe(true);
  expect(c.detached).toBe(true);
  expect(c.headThere).toBe(s.out.head);
});

test("budget: the reviewer's cost counts against the Task", () => {
  const s = setup({ files: ["guard/core.txt"], hold: ["guard/core.txt"] });
  expect(s.out.costUsd).toBeCloseTo(s.otherCost + 0.7, 5);
});
