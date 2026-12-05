import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { advance, start, type Deps } from "./run.ts";
import { listTasks, loadTaskRecord, saveTask, statusLines } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const result = (extra = {}) => JSON.stringify({ summary: "did it", assumptions: [], ...extra });
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });

function setup(o: { agentText: string; gateOk?: boolean; commit?: boolean; deliverFails?: boolean }) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const posts: { text: string; id?: string }[] = [];
  const deps: Deps = {
    agent: (opts) => {
      if (o.commit !== false) {
        writeFileSync(join(opts.cwd, "a.txt"), "a");
        git(opts.cwd, ["add", "-A"]);
        git(opts.cwd, ["commit", "-q", "-m", "work"]);
      }
      return agentRun(o.agentText);
    },
    gate: () => ({ ok: o.gateOk !== false, output: "gate output", costUsd: 0.25, reason: o.gateOk === false ? "Gate still failing" : "" }),
    deliver: () => {
      if (o.deliverFails) throw new Error("push rejected");
      return "https://x/pr/1";
    },
    post: (_cwd, _source, text, id) => {
      posts.push({ text, id });
      return id ?? "99";
    },
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", setup: [], gate: [], model: "m", caps: { maxTurns: 1, maxBudgetUsd: 1, wallMinutes: 1, repairRounds: 0 } } as Target;
  return { repo, home, deps, target, posts };
}

test("advance: intake to done, saving every state and keeping one status comment", () => {
  const s = setup({ agentText: result() });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(loadTaskRecord("t", rec.runId, s.home).state).toBe("intake");
  rec.task.source = "github:5";
  const out = advance(rec, s.target, s.home, s.deps);
  expect(out.outcome).toBe("committed");
  const saved = loadTaskRecord("t", rec.runId, s.home);
  expect(saved).toMatchObject({ state: "done", pr: "https://x/pr/1", costUsd: 0.75, summary: "did it", statusCommentId: "99" });
  expect(saved.history.map((h) => h.state)).toEqual(["intake", "build", "verify", "ship", "done"]);
  expect(s.posts.map((p) => p.id)).toEqual([undefined, "99", "99", "99"]); // created once, then edited
  expect(s.posts.at(-1)!.text).toBe("lightsout: **done**\n\nhttps://x/pr/1\n\n<!-- lightsout -->");
});

test("advance: a question stops the Task with the reason, and a failing comment does not", () => {
  const s = setup({ agentText: result({ question: "which db?" }) });
  s.deps.post = () => {
    throw new Error("no network");
  };
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.source = "github:5";
  const out = advance(rec, s.target, s.home, s.deps);
  expect(out.outcome).toBe("stopped");
  const saved = loadTaskRecord("t", rec.runId, s.home);
  expect(saved).toMatchObject({ state: "stopped", reason: "agent asked: which db?", commentError: "no network" });
  expect(saved.history.map((h) => h.state)).toEqual(["intake", "build", "stopped"]);
});

test("advance: a failing Gate stops the Task", () => {
  const s = setup({ agentText: result(), gateOk: false });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  expect(loadTaskRecord("t", rec.runId, s.home)).toMatchObject({ state: "stopped", reason: "Gate still failing" });
});

test("status: lists Tasks that aren't done with state, age, title and what they wait for", () => {
  const s = setup({ agentText: result() });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(statusLines(undefined, s.home, Date.parse(rec.history[0].at) + 2 * 3_600_000)).toEqual([`t ${rec.runId} intake 2h Add a thing`]);
  advance(rec, s.target, s.home, s.deps);
  expect(statusLines("t", s.home)).toEqual([]);
  expect(listTasks("t", s.home)).toHaveLength(1);
  saveTask({ ...rec, state: "waiting", waitingFor: { kind: "question", text: "which db?" } }, s.home);
  expect(statusLines("t", s.home)[0]).toContain("waiting for question: which db?");
});
