// Acceptance tests: the PR body only claims checks that ran (Gate, sealed tests, setup, private check), on the
// normal path and on the retry path that leaves out the stopped attempt's summary.
// NOT covered: the exact wording beyond "clean checkout" and "passed"; the Gate/sealed output sections;
// mutation notes; sync notes; the Azure PR body; the private check's own sentence (see private-check.sealed.test.ts).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { advance, retry, start, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
const result = () => JSON.stringify({ summary: "did it", assumptions: [] });

function setup(o: { sealed?: boolean; gate?: string[]; failFirstDelivery?: boolean }) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const bodies: string[] = [];
  let deliveries = 0;
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), `require("fs").existsSync("a.txt") || process.exit(1)`);
        return agentRun(JSON.stringify({ files: ["x.test.js"] }));
      }
      writeFileSync(join(opts.cwd, "a.txt"), "a");
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return agentRun(result());
    },
    gate: () => ({ ok: true, output: "gate output", costUsd: 0, reason: "" }),
    deliver: (d) => {
      deliveries++;
      if (o.failFirstDelivery && deliveries === 1) throw new Error("network down");
      bodies.push(d.body);
      return "https://x/pr/1";
    },
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: o.gate ?? [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, stallMinutes: 15, repairRounds: 0 }, ...(o.sealed ? { sealed: { run: "node {files}" } } : {}) } as unknown as Target;
  const run = () => {
    const rec = start("t", target, "Add a thing", home, deps);
    return { rec, out: advance(rec, target, home, deps) };
  };
  /** Ship on a retry whose summary is left out: delivery fails once, retry, then mark the result stale. */
  const runRetried = () => {
    const rec = start("t", target, "Add a thing", home, deps);
    const first = advance(rec, target, home, deps);
    expect(first.state).toBe("stopped");
    retry(rec, target, home, deps);
    rec.resultStale = true;
    return { rec, out: advance(rec, target, home, deps) };
  };
  return { bodies, run, runRetried };
}

const claimsSealed = /sealed tests?\b[^\n]*\bpass/i;
const claimsGate = /\bgate\b[^\n]*\bpass/i;

test("normal path, no sealed tests, Gate or setup: the body claims nothing passed but keeps 'clean checkout'", () => {
  const s = setup({});
  const { out } = s.run();
  expect(out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  expect(s.bodies[0]).toContain("clean checkout");
  expect(s.bodies[0]).not.toMatch(claimsSealed);
  expect(s.bodies[0]).not.toMatch(claimsGate);
});

test("retry path, no sealed tests or Gate: the stale-summary sentence claims nothing passed", () => {
  const s = setup({ failFirstDelivery: true });
  const { out } = s.runRetried();
  expect(out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  expect(s.bodies).toHaveLength(1);
  expect(s.bodies[0]).toContain("left out"); // the stale-result notice is still there
  expect(s.bodies[0]).not.toMatch(claimsSealed);
  expect(s.bodies[0]).not.toMatch(claimsGate);
});

test("worst wrong answer: a Gate but no sealed tests says the Gate passed and never the sealed tests", () => {
  const s = setup({ gate: [`node -e "process.exit(0)"`] });
  const { out } = s.run();
  expect(out.state).toBe("done");
  expect(s.bodies[0]).toContain("clean checkout");
  expect(s.bodies[0]).toMatch(claimsGate);
  expect(s.bodies[0]).not.toMatch(claimsSealed);
});

test("retry path with a Gate but no sealed tests: Gate claimed, sealed tests not", () => {
  const s = setup({ gate: [`node -e "process.exit(0)"`], failFirstDelivery: true });
  const { out } = s.runRetried();
  expect(out.state).toBe("done");
  expect(s.bodies[0]).toMatch(claimsGate);
  expect(s.bodies[0]).not.toMatch(claimsSealed);
});

test("control: with sealed tests the body still says they passed in a clean checkout, on both paths", () => {
  const s = setup({ sealed: true });
  expect(s.run().out.state).toBe("done");
  expect(s.bodies[0]).toMatch(/sealed tests[^\n]*passed[^\n]*clean checkout/i);
  const r = setup({ sealed: true, failFirstDelivery: true });
  expect(r.runRetried().out.state).toBe("done");
  expect(r.bodies[0]).toContain("left out");
  expect(r.bodies[0]).toMatch(/sealed tests[^\n]*passed on the retry/i);
});
