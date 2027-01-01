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

// The plain Claude Code baseline of `bench --baseline`, with a stub agent.

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const check = `process.exit(require("fs").existsSync("a.txt") && require("fs").readFileSync("a.txt", "utf8") === "ok" ? 0 : 1)`;

function setup(plain: (prompt: string, cwd: string) => AgentRun, lightsout: (cwd: string) => void) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const sha = git(repo, ["rev-parse", "HEAD"]);
  const prompts: string[] = [];
  const gateCalls: (string[] | undefined)[] = [];
  const work = (content: string, cwd: string) => {
    writeFileSync(join(cwd, "a.txt"), content);
    git(cwd, ["add", "-A"]);
    git(cwd, ["commit", "-q", "-m", "work"]);
  };
  const deps: Deps = {
    // The pipeline's calls carry the JSON schema; the baseline's call does not.
    agent: (o: Parameters<Deps["agent"]>[0]) => {
      prompts.push(o.prompt);
      if (o.jsonSchema) { lightsout(o.cwd); work("ok", o.cwd); return { ok: true, reason: "", costUsd: 1, sessionId: "s", text: JSON.stringify({ summary: "x", assumptions: [] }), stdout: "{}", stderr: "", turns: 2 }; }
      return plain(o.prompt, o.cwd);
    },
    gate: (g: { passEnv?: string[] }) => { gateCalls.push(g.passEnv); return { ok: true, output: "gate", reason: "" }; },
    deliver: () => { throw new Error("deliver must not run"); },
    merge: () => { throw new Error("merge must not run"); },
    post: () => { throw new Error("post must not run"); },
    comments: () => [],
    ping: async () => { throw new Error("ping must not run"); },
    load: () => { throw new Error("load"); },
    issues: () => [],
    issueState: () => "CLOSED",
  } as unknown as Deps;
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: true, merge: true, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, sealed: { run: "node {files}", mutants: 10 } } as Target;
  const entries: BenchEntry[] = [1, 2].map((n) => ({
    runId: `r${n}`, task: { id: `${n}`, title: `Task ${n}`, body: `do task ${n}`, source: `github:${n}` }, baseSha: sha,
    sealed: [{ path: "c.check.js", sha256: createHash("sha256").update(check).digest("hex"), content: check }],
  }));
  const suiteFile = join(tmp(), "t.bench.json");
  writeFileSync(suiteFile, JSON.stringify(entries));
  const configFile = join(tmp(), "t.json");
  writeFileSync(configFile, "{}");
  const home = tmp();
  return { prompts, gateCalls, run: (o: { runs?: number; baseline?: boolean } = {}) => benchRun({ name: "t", target, suiteFile, configFile, root: process.cwd(), home, deps, ...o }) };
}

const ok = (): AgentRun => ({ ok: true, reason: "", costUsd: 0.25, text: "done", stdout: "", stderr: "", turns: 4 });


test("without --baseline nothing changes: no plain calls, no comparison", () => {
  const s = setup(() => { throw new Error("no plain call expected"); }, () => {});
  const { lines, results } = s.run();
  expect(lines).toEqual(["#1 pass", "#2 pass", expect.stringMatching(/^pass rate 2\/2/)]);
  expect(results.baseline).toBeUndefined();
});

test("an infrastructure stop in the plain call is an error and stays out of the totals", () => {
  const s = setup(() => ({ ok: false, reason: "You've hit your usage limit", costUsd: 0, stdout: "", stderr: "" }), () => {});
  const { lines } = s.run({ baseline: true });
  expect(lines.find((l) => l.startsWith("baseline: "))).toMatch(/^baseline: pass rate 0\/0,/);
  expect(lines).toContain("#1 plain error");
});

test("the baseline replay's Gate gets the same passEnv as its setup: the shell's variables", () => {
  process.env.LO_BASELINE_VAR = "1";
  const s = setup(ok, () => {});
  s.run({ baseline: true });
  expect(s.gateCalls.length).toBeGreaterThan(0);
  expect(s.gateCalls.every((p) => p?.includes("LO_BASELINE_VAR"))).toBe(true);
});
