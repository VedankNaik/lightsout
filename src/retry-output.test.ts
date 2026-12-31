// Acceptance tests: retry() from a stopped build reads the saved agent.json the way readOutput() does
// (structured_output first, then result).
// Not covered: retry from other states (verify, ship), real claude output, or what `result` holds beside structured_output.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { advance, retry, start, type Deps } from "./run.ts";
import { loadTaskRecord } from "./task.ts";
import { loadTask } from "./intake.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const answer = (summary: string) => ({ summary, assumptions: [], question: null });
const run = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });

/** A Task stopped in build because the first agent run gave no usable result. */
function stoppedBuild() {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  let calls = 0;
  const deps: Deps = {
    agent: (opts) => {
      calls++;
      if (calls === 1) {
        writeFileSync(join(opts.cwd, "a.txt"), "a");
        git(opts.cwd, ["add", "-A"]);
        git(opts.cwd, ["commit", "-q", "-m", "work"]);
        return run("not json");
      }
      return run(JSON.stringify(answer("agent ran again")));
    },
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }),
    deliver: () => "https://x/pr/1",
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, stallMinutes: 15, repairRounds: 0 } } as Target;
  const rec = start("t", target, "Add a thing", home, deps);
  advance(rec, target, home, deps);
  expect(loadTaskRecord("t", rec.runId, home).state).toBe("stopped");
  const retryWith = (saved: unknown) => {
    writeFileSync(join(rec.runDir, "agent.json"), JSON.stringify(saved));
    const before = calls;
    const out = advance(retry(loadTaskRecord("t", rec.runId, home), target, home, deps), target, home, deps);
    return { out, agentRuns: calls - before };
  };
  return { retryWith };
}

test("retry: a valid structured_output beside result 'Done.' is used and the agent does not run again", () => {
  const { retryWith } = stoppedBuild();
  const { out, agentRuns } = retryWith({ is_error: false, result: "Done.", structured_output: answer("saved answer") });
  expect(agentRuns).toBe(0);
  expect(out).toMatchObject({ state: "done", summary: "saved answer" });
});

test("retry: structured_output alone (no result) is used and the agent does not run again", () => {
  const { retryWith } = stoppedBuild();
  const { out, agentRuns } = retryWith({ is_error: false, structured_output: answer("only structured") });
  expect(agentRuns).toBe(0);
  expect(out).toMatchObject({ state: "done", summary: "only structured" });
});

test("control: a saved plain result that parses is still used without running the agent", () => {
  const { retryWith } = stoppedBuild();
  const { out, agentRuns } = retryWith({ is_error: false, result: JSON.stringify(answer("plain result")) });
  expect(agentRuns).toBe(0);
  expect(out).toMatchObject({ state: "done", summary: "plain result" });
});

test("worst wrong answer: an invalid structured_output (no summary) is not accepted; the agent runs again", () => {
  const { retryWith } = stoppedBuild();
  const { out, agentRuns } = retryWith({ is_error: false, result: "Done.", structured_output: { assumptions: [] } });
  expect(agentRuns).toBe(1);
  expect(out).toMatchObject({ state: "done", summary: "agent ran again" });
});

test("worst wrong answer: a saved error run (is_error true) is not accepted even with a valid structured_output", () => {
  const { retryWith } = stoppedBuild();
  const { out, agentRuns } = retryWith({ is_error: true, result: "boom", structured_output: answer("from a failed run") });
  expect(agentRuns).toBe(1);
  expect(out).toMatchObject({ state: "done", summary: "agent ran again" });
});
