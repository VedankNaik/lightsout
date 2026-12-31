// Acceptance tests for "ship: show screenshots of visual changes in the PR".
// Assumed interface (the Task leaves it open): a Target opts in with `screenshots: ["name.png", ...]`, the names of
// PNGs the private check writes to LIGHTSOUT_EVIDENCE; they go to a separate evidence branch on origin and the PR body shows them.
// NOT covered: the evidence branch's name, the exact markdown or URL form of the image links, the Azure Repos
// delivery path, cleaning up old evidence branches, image size limits, the README and ADR text.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { Target } from "./config.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { advance, start, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const fwd = (p: string) => p.replaceAll("\\", "/");
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
const PNG = (tag: string) => Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from(tag)]);

/** A private check outside the Target that writes result.png and a private.png into LIGHTSOUT_EVIDENCE, then accepts. */
function checkProgram() {
  const dir = tmp();
  writeFileSync(join(dir, "result.png"), PNG("RESULT-PIXELS"));
  writeFileSync(join(dir, "private.png"), PNG("CUSTOMER-EMAIL-PIXELS"));
  writeFileSync(join(dir, "check.js"), `
const fs = require("fs"), path = require("path");
const ev = process.env.LIGHTSOUT_EVIDENCE;
if (ev) for (const n of ["result.png", "private.png"]) fs.copyFileSync(path.join(${JSON.stringify(fwd(dir))}, n), path.join(ev, n));
process.exit(0);
`);
  return `node "${fwd(join(dir, "check.js"))}"`;
}

function setup(extra: Record<string, unknown>) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const origin = tmp();
  git(origin, ["init", "-q", "--bare", "-b", "main"]);
  git(repo, ["remote", "add", "origin", origin]);
  git(repo, ["push", "-q", "origin", "main"]);
  const home = tmp();
  const bodies: string[] = [];
  const deps: Deps = {
    agent: (opts) => {
      writeFileSync(join(opts.cwd, "a.txt"), "a");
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
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, privateCheck: checkProgram(), ...extra } as unknown as Target;
  const run = () => {
    const rec = start("t", target, "Change the button colour", home, deps);
    const out = advance(rec, target, home, deps);
    return { rec, out };
  };
  /** Every branch on origin, with the files at its tip. */
  const remote = () => Object.fromEntries(
    git(origin, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]).split("\n").filter(Boolean)
      .map((b) => [b, git(origin, ["ls-tree", "-r", "--name-only", b]).split("\n").filter(Boolean)]),
  ) as Record<string, string[]>;
  const blob = (branch: string, file: string) => execBlob(origin, branch, file);
  return { repo, origin, bodies, run, remote, blob };
}

import { execFileSync } from "node:child_process";
const execBlob = (cwd: string, branch: string, file: string) => execFileSync("git", ["show", `${branch}:${file}`], { cwd });

test("opted in: the named image is stored on a separate evidence branch, byte for byte, and the PR body shows it", () => {
  const s = setup({ screenshots: ["result.png"] });
  const { rec, out } = s.run();
  expect(out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  const branches = s.remote();
  const evidence = Object.keys(branches).filter((b) => b !== "main" && b !== rec.branch && branches[b].some((f) => f.endsWith("result.png")));
  expect(evidence).toHaveLength(1);
  expect(s.blob(evidence[0], branches[evidence[0]].find((f) => f.endsWith("result.png"))!).equals(PNG("RESULT-PIXELS"))).toBe(true);
  expect(s.bodies).toHaveLength(1);
  expect(s.bodies[0]).toContain("result.png");
  expect(s.bodies[0]).toMatch(/!\[[^\]]*\]\([^)]*result\.png[^)]*\)/); // rendered as an image
});

test("opted in: the Task branch and main stay free of images, so they never enter the repo's history", () => {
  const s = setup({ screenshots: ["result.png"] });
  const { rec } = s.run();
  expect(git(s.repo, ["ls-tree", "-r", "--name-only", rec.branch]).split("\n").filter((f) => f.endsWith(".png"))).toEqual([]);
  const branches = s.remote();
  expect(branches.main.filter((f) => f.endsWith(".png"))).toEqual([]);
  if (branches[rec.branch]) expect(branches[rec.branch].filter((f) => f.endsWith(".png"))).toEqual([]);
});

test("worst case: an image the check wrote but the Target did not name is never published", () => {
  const s = setup({ screenshots: ["result.png"] });
  s.run();
  expect(Object.values(s.remote()).flat().filter((f) => f.endsWith("result.png"))).toHaveLength(1); // the named one is published
  expect(Object.values(s.remote()).flat().filter((f) => f.endsWith("private.png"))).toEqual([]);
  expect(s.bodies[0]).not.toContain("private.png");
});

test("control: a Target that does not opt in gets no evidence branch and no images in the PR, even though the check wrote PNGs", () => {
  const s = setup({});
  const { rec, out } = s.run();
  expect(out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  expect(Object.keys(s.remote()).filter((b) => b !== "main" && b !== rec.branch)).toEqual([]);
  expect(Object.values(s.remote()).flat().filter((f) => f.endsWith(".png"))).toEqual([]);
  expect(s.bodies[0]).not.toMatch(/\.png/);
  expect(s.bodies[0]).not.toMatch(/!\[/);
});

test("config: screenshots is absent by default and accepts plain .png names; paths and other types are refused", () => {
  const root = tmp();
  expect(Target.parse({ path: root }).screenshots).toBeUndefined();
  expect(Target.safeParse({ path: root, screenshots: ["result.png", "dark-mode.png"] }).success).toBe(true);
  for (const bad of [["../secret.png"], ["a/b.png"], ["photo.jpg"], []]) expect(Target.safeParse({ path: root, screenshots: bad }).success, JSON.stringify(bad)).toBe(false);
});
