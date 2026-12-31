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
    gate: () => ({ ok: true, output: "gate", reason: "" }),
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
  return { prompts, run: (o: { runs?: number; baseline?: boolean } = {}) => benchRun({ name: "t", target, suiteFile, configFile, root: process.cwd(), home, deps, ...o }) };
}

const ok = (): AgentRun => ({ ok: true, reason: "", costUsd: 0.25, text: "done", stdout: "", stderr: "", turns: 4 });

test("--baseline scores a plain agent call with the sealed tests, next to lightsout, and says the suite favours lightsout", () => {
  // The plain call solves Task 1 only.
  const s = setup((p, cwd) => {
    writeFileSync(join(cwd, "a.txt"), p.includes("do task 1") ? "ok" : "no");
    return ok();
  }, () => {});
  const { lines, results } = s.run({ baseline: true, runs: 1 });
  expect(lines).toContain("#1 lightsout pass, plain pass");
  expect(lines).toContain("#2 lightsout pass, plain fail");
  expect(lines).toContain("2 Tasks x 1 run per side; 2 runs answered on both sides:");
  expect(lines.find((l) => l.startsWith("lightsout: "))).toMatch(/^lightsout: pass rate 2\/2, cost \$2, [\d.]+ minutes$/);
  expect(lines.find((l) => l.startsWith("plain Claude Code: "))).toMatch(/^plain Claude Code: pass rate 1\/2, cost \$0\.5, [\d.]+ minutes$/);
  expect(lines.at(-1)).toBe("Note: the suite holds only Tasks lightsout already merged, which favours lightsout.");
  expect(results.baseline?.map((r) => [r.runId, r.outcome, r.repairRounds, r.turns])).toEqual([["r1", "pass", 0, 4], ["r2", "fail", 0, 4]]);
  // The plain call is told nothing about sealed tests or a JSON result.
  const plain = s.prompts.filter((p) => !p.includes("JSON object"));
  expect(plain).toHaveLength(2);
  expect(plain.join("")).not.toMatch(/sealed/i);
});

test("without --baseline nothing changes: no plain calls, no comparison", () => {
  const s = setup(() => { throw new Error("no plain call expected"); }, () => {});
  const { lines, results } = s.run();
  expect(lines).toEqual(["#1 pass", "#2 pass", expect.stringMatching(/^pass rate 2\/2/)]);
  expect(results.baseline).toBeUndefined();
});

test("an infrastructure stop in the plain call is an error and stays out of the totals", () => {
  const s = setup(() => ({ ok: false, reason: "You've hit your usage limit", costUsd: 0, stdout: "", stderr: "" }), () => {});
  const { lines } = s.run({ baseline: true });
  expect(lines).toContain("2 Tasks x 1 run per side; 0 runs answered on both sides:");
  expect(lines).toContain("#1 lightsout pass, plain error");
});
