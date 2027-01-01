import { stripSealMarker } from "./sealmark.ts";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { beforeAll, expect, test, vi } from "vitest";
import { agentArgs, type AgentRun } from "./agent.ts";
import { runCommands } from "./gate.ts";
import { loadTarget, type Target } from "./config.ts";
import { agentEnv, fingerprintDiff, git, gitCodeFingerprint, gitEnv } from "./git.ts";
import { resultJsonSchema } from "./result.ts";
import { isApproval, loadTask, questionComment, repliesAfterQuestion } from "./intake.ts";
import { advance, builderName, findReply, flushPings, resume, retry, shouldStopWatching, start, watchRound, type Deps } from "./run.ts";
import { listTasks, loadTaskRecord, saveTask, statusLines } from "./task.ts";
import { appendActivity } from "./activity.ts";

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
    gate: () => ({ ok: o.gateOk !== false, output: "gate output", costUsd: 0, reason: o.gateOk === false ? "Gate still failing" : "" }),
    deliver: () => {
      if (o.deliverFails) throw new Error("push rejected");
      return "https://x/pr/1";
    },
    merge: () => {},
    post: (_cwd, _source, text, id) => {
      posts.push({ text, id });
      return id ?? "99";
    },
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => (intake === "github" ? { id: `issue-${ref}`, title: `Issue ${ref}`, body: `# Issue ${ref}`, source: `github:${ref}` } : loadTask(intake, ref, cwd)),
    issues: () => [],
    issueState: () => "CLOSED",
    blockers: () => [],
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, stallMinutes: 15, repairRounds: 0 } } as Target;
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
  expect(saved).toMatchObject({ state: "done", pr: "https://x/pr/1", costUsd: 0.5, summary: "did it", statusCommentId: "99" });
  expect(saved.history.map((h) => h.state)).toEqual(["intake", "build", "verify", "ship", "done"]);
  expect(s.posts.map((p) => p.id)).toEqual([undefined, "99", "99", "99"]); // created once, then edited
  expect(s.posts.at(-1)!.text).toBe("lightsout: **done**\n\nhttps://x/pr/1\n\n<!-- lightsout -->");
});

test("activity: every state change and step of a Run goes to the Target's feed, and the agent is told where its tool calls go", () => {
  const s = setup({ agentText: result() });
  const feeds: unknown[] = [];
  const agent = s.deps.agent;
  s.deps.agent = (opts) => (feeds.push(opts.feed), agent(opts));
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  watchRound("t", s.target, s.home, s.deps);
  const p = `text ${rec.runId}`;
  expect(feeds).toEqual([{ home: s.home, target: "t", prefix: p }]);
  const lines = readFileSync(join(s.home, "activity-t.log"), "utf8").trimEnd().split("\n").map((l) => l.replace(/^\S+ \S+ /, ""));
  expect(lines).toEqual([`${p} -> intake`, `${p} -> build`, `${p} agent: finished, $0.50`, `${p} -> verify`, `${p} verify: running the Gate`, `${p} -> ship`, `${p} ship: delivered https://x/pr/1`, `${p} -> done`, "watch: waiting 0, resumed none"]);
});

test("advance: a question waits, posts its own marked comment, and a failing comment does not stop it", () => {
  const s = setup({ agentText: result({ question: "which db?" }) });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.source = "github:5";
  advance(rec, s.target, s.home, s.deps);
  expect(s.posts.at(-1)!.text).toBe("lightsout has a question:\n\nwhich db?\n\nRisk: high\n\n<!-- lightsout -->");
  expect(s.posts.at(-1)!.id).toBeUndefined();

  const f = setup({ agentText: result({ question: "which db?" }) });
  const rec2 = start("t", f.target, "Add a thing", f.home, f.deps);
  rec2.task.source = "github:5";
  f.deps.post = () => {
    throw new Error("no network");
  };
  const out = advance(rec2, f.target, f.home, f.deps);
  expect(out.outcome).toBe("waiting");
  const saved = loadTaskRecord("t", rec2.runId, f.home);
  expect(saved).toMatchObject({ state: "waiting", waitingFor: { kind: "question", text: "which db?" }, sessionId: "s1", commentError: "no network" });
  expect(saved.history.map((h) => h.state)).toEqual(["intake", "build", "waiting"]);
});

test("replies: only unmarked comments after the question count", () => {
  const m = "<!-- lightsout -->";
  expect(repliesAfterQuestion(["old chatter", `status ${m}`, `question ${m}`, "use sqlite", "and WAL"])).toEqual(["use sqlite", "and WAL"]);
  expect(repliesAfterQuestion([`question ${m}`])).toEqual([]);
});

test("resume: a reply from the ticket or --reply resumes the session and reaches done", () => {
  const s = setup({ agentText: result({ question: "which db?" }) });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.source = "github:5";
  advance(rec, s.target, s.home, s.deps);
  s.deps.comments = () => [`q <!-- lightsout -->`];
  expect(findReply(rec, s.target, undefined, s.deps)).toBeUndefined();
  s.deps.comments = () => [`q <!-- lightsout -->`, "use sqlite"];
  expect(findReply(rec, s.target, undefined, s.deps)).toBe("use sqlite");

  const seen: { prompt: string; resume?: string }[] = [];
  s.deps.agent = (opts) => {
    seen.push({ prompt: opts.prompt, resume: opts.resume });
    return agentRun(result());
  };
  const out = advance(resume(rec, s.target, "use sqlite", s.home, s.deps), s.target, s.home, s.deps);
  expect(out.outcome).toBe("committed");
  expect(seen).toHaveLength(1);
  expect(seen[0].resume).toBe("s1");
  expect(seen[0].prompt).toContain("use sqlite");
  expect(loadTaskRecord("t", rec.runId, s.home)).toMatchObject({ state: "done" });
});

test("resume: a gone session starts a fresh call with the question and reply; other failures are not retried", () => {
  const s = setup({ agentText: result({ question: "which db?" }) });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  const seen: { prompt: string; resume?: string }[] = [];
  s.deps.agent = (opts) => {
    seen.push({ prompt: opts.prompt, resume: opts.resume });
    if (opts.resume) return { ...agentRun(""), ok: false, reason: "exit 1, no JSON result", sessionId: undefined, stderr: `No conversation found with session ID: ${opts.resume}` };
    return { ...agentRun(result()), sessionId: "s2" };
  };
  const out = advance(resume(rec, s.target, "use sqlite", s.home, s.deps), s.target, s.home, s.deps);
  expect(out.outcome).toBe("committed");
  expect(seen.map((c) => c.resume)).toEqual(["s1", undefined]);
  expect(seen[1].prompt).toContain("Add a thing");
  expect(seen[1].prompt).toContain("which db?");
  expect(seen[1].prompt).toContain("use sqlite");
  expect(seen[1].prompt).toContain("git log");
  expect(seen[1].prompt).toContain("Your last message must be only this JSON object");
  expect(rec.sessionId).toBe("s2");

  const o = waitingOn("which db?");
  const calls: (string | undefined)[] = [];
  o.s.deps.agent = (opts) => {
    calls.push(opts.resume);
    return { ...agentRun(""), ok: false, reason: "exit 1, no JSON result", stderr: "some other error" };
  };
  expect(advance(resume(o.rec, o.s.target, "x", o.s.home, o.s.deps), o.s.target, o.s.home, o.s.deps).outcome).toBe("failed");
  expect(calls).toEqual(["s1"]);
});

test("resume: text Tasks have no ticket to read, so only --reply works", () => {
  const s = setup({ agentText: result({ question: "which db?" }) });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  s.deps.comments = () => [];
  expect(findReply(rec, s.target, undefined, s.deps)).toBeUndefined();
  expect(findReply(rec, s.target, "sqlite", s.deps)).toBe("sqlite");
});

test("watch: a round resumes the waiting Task with a reply, leaves the other, and prints one line", async () => {
  const s = setup({ agentText: result({ question: "which db?" }) });
  const a = start("t", s.target, "Add a thing", s.home, s.deps);
  a.task.source = "github:1";
  advance(a, s.target, s.home, s.deps);
  const b = start("t", s.target, "Add another", s.home, s.deps);
  b.task.source = "github:2";
  advance(b, s.target, s.home, s.deps);
  s.deps.comments = (_cwd, source) => (source === "github:1" ? ["q <!-- lightsout -->", "use sqlite"] : ["q <!-- lightsout -->"]);
  s.deps.agent = () => agentRun(result());
  const { line } = watchRound("t", s.target, s.home, s.deps, new Date(2026, 11, 5, 9, 8, 7));
  expect(line).toBe(`[09:08:07] waiting 2, resumed ${a.runId}`);
  expect(loadTaskRecord("t", a.runId, s.home).state).toBe("done");
  expect(loadTaskRecord("t", b.runId, s.home).state).toBe("waiting");
});

function waitingOn(question: object | string, source = "github:1") {
  const s = setup({ agentText: result({ question }) });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.source = source;
  advance(rec, s.target, s.home, s.deps);
  const waitedSince = Date.parse(loadTaskRecord("t", rec.runId, s.home).history.at(-1)!.at);
  const later = new Date(waitedSince + 9 * 3_600_000); // past the 8 hour timeout
  s.deps.comments = () => ["q <!-- lightsout -->"];
  return { s, rec, later, early: new Date(waitedSince + 3_600_000) };
}

test("watch timeout: low risk with a default resumes, records the Assumption and comments; it reaches the PR body", () => {
  const { s, rec, later } = waitingOn({ text: "which db?", risk: "low", default: "sqlite" });
  const prompts: string[] = [];
  s.deps.agent = (opts) => {
    prompts.push(opts.prompt);
    return agentRun(result({ assumptions: [{ point: "p", assumed: "a", why: "w", risk: "low" }] }));
  };
  const bodies: string[] = [];
  s.deps.deliver = ((...args: unknown[]) => {
    bodies.push(JSON.stringify(args));
    return "https://x/pr/1";
  }) as Deps["deliver"];
  expect(watchRound("t", s.target, s.home, s.deps, later).line).toContain(`resumed ${rec.runId}`);
  expect(prompts[0]).toContain("No answer within 8 hours. Go ahead with your recommended default: sqlite.");
  const saved = loadTaskRecord("t", rec.runId, s.home);
  expect(saved.state).toBe("done");
  expect(saved.lightsoutAssumptions).toEqual([{ point: "which db?", assumed: "sqlite", why: "no answer within 8 hours", risk: "low" }]);
  expect(saved.assumptions).toHaveLength(1);
  expect(s.posts.some((p) => p.text.includes("going ahead with the recommended default: sqlite"))).toBe(true);
  expect(bodies[0]).toContain("no answer within 8 hours");
});

test("watch timeout: high risk posts one blocked comment across two rounds and stays waiting", () => {
  for (const q of [{ text: "which db?", risk: "high", default: "sqlite" }, "which db?", { text: "which db?", risk: "low" }]) {
    const { s, rec, later } = waitingOn(q);
    const before = s.posts.length;
    watchRound("t", s.target, s.home, s.deps, later);
    watchRound("t", s.target, s.home, s.deps, later);
    expect(s.posts).toHaveLength(before + 1);
    expect(s.posts.at(-1)!.text).toContain("blocked until someone answers");
    expect(loadTaskRecord("t", rec.runId, s.home)).toMatchObject({ state: "waiting", blockedPosted: true });
  }
});

test("watch timeout: a plan never times out", () => {
  const s = setup({ agentText: result() });
  s.target.planGate = true;
  s.deps.agent = () => agentRun("the plan");
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.source = "github:1";
  advance(rec, s.target, s.home, s.deps);
  const before = s.posts.length;
  s.deps.comments = () => ["plan <!-- lightsout -->"];
  watchRound("t", s.target, s.home, s.deps, new Date(Date.now() + 100 * 3_600_000));
  expect(s.posts).toHaveLength(before);
  expect(loadTaskRecord("t", rec.runId, s.home).state).toBe("waiting");
});

test("watch timeout: a reply before the timeout wins, and before the timeout nothing happens", () => {
  const { s, rec, early } = waitingOn({ text: "which db?", risk: "low", default: "sqlite" });
  const before = s.posts.length;
  watchRound("t", s.target, s.home, s.deps, early);
  expect(s.posts).toHaveLength(before);
  expect(loadTaskRecord("t", rec.runId, s.home).state).toBe("waiting");
  const prompts: string[] = [];
  s.deps.agent = (opts) => {
    prompts.push(opts.prompt);
    return agentRun(result());
  };
  s.deps.comments = () => ["q <!-- lightsout -->", "use postgres"];
  watchRound("t", s.target, s.home, s.deps, new Date(early.getTime() + 20 * 3_600_000));
  expect(prompts[0]).toContain("use postgres");
  expect(prompts[0]).not.toContain("No answer within");
  expect(loadTaskRecord("t", rec.runId, s.home).lightsoutAssumptions).toBeUndefined();
});

test("question comment shows risk and default", () => {
  expect(questionComment({ text: "q?", risk: "low", default: "yes" })).toBe("lightsout has a question:\n\nq?\n\nRisk: low\nRecommended default: yes\n\n<!-- lightsout -->");
});

test("isApproval: approval words alone, near misses don't count", () => {
  for (const ok of ["approve", "Approved", " LGTM! ", "yes.", "go", "OK", "  Ok,\n"]) expect(isApproval(ok), ok).toBe(true);
  for (const no of ["yes but use X", "no", "ok, but add tests", "go ahead and use sqlite", "approve it", "", "lgtm lgtm"]) expect(isApproval(no), no).toBe(false);
});

test("plan gate: plan, a reply re-plans, approval builds and reaches done", () => {
  const s = setup({ agentText: result() });
  s.target.planGate = true;
  const seen: { prompt: string; resume?: string; plan?: boolean }[] = [];
  s.deps.agent = (opts) => {
    seen.push({ prompt: opts.prompt, resume: opts.resume, plan: opts.plan });
    if (!opts.plan) {
      writeFileSync(join(opts.cwd, "a.txt"), "a");
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return agentRun(result());
    }
    return agentRun(seen.length === 1 ? "plan one" : "plan two");
  };
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.source = "github:5";
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("waiting");
  expect(rec.waitingFor).toEqual({ kind: "plan", text: "plan one" });
  expect(s.posts.at(-1)!.text).toContain("lightsout plan:\n\nplan one");
  expect(s.posts.at(-1)!.text).toContain("<!-- lightsout -->");

  expect(advance(resume(rec, s.target, "yes but use sqlite", s.home, s.deps), s.target, s.home, s.deps).outcome).toBe("waiting");
  expect(seen[1]).toMatchObject({ resume: "s1", plan: true });
  expect(seen[1].prompt).toContain("yes but use sqlite");
  expect(rec.waitingFor?.text).toBe("plan two");

  const out = advance(resume(rec, s.target, "LGTM", s.home, s.deps), s.target, s.home, s.deps);
  expect(out.outcome).toBe("committed");
  expect(seen[2]).toMatchObject({ resume: "s1", plan: undefined });
  expect(seen[2].prompt).toContain("The plan is approved. Implement it.");
  expect(seen[2].prompt).toContain("Your last message must be only this JSON object");
  expect(loadTaskRecord("t", rec.runId, s.home).history.map((h) => h.state)).toEqual(["intake", "plan", "waiting", "plan", "waiting", "build", "verify", "ship", "done"]);
});

test("plan gate: --no-plan on the Task skips the plan", () => {
  const s = setup({ agentText: result() });
  s.target.planGate = true;
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.plan = false;
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("committed");
  expect(rec.history.map((h) => h.state)).not.toContain("plan");
});

test("plan gate: off by default; --plan on the Task turns it on", () => {
  const s = setup({ agentText: result() });
  const file = join(mkdtempSync(join(tmpdir(), "cfg-")), "t.json");
  writeFileSync(file, '{ "path": "x" }');
  expect(loadTarget(file).planGate).toBe(false);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.plan = true;
  advance(rec, s.target, s.home, s.deps);
  expect(rec.history.map((h) => h.state)).toContain("plan");
});

test("advance: a failing Gate stops the Task", () => {
  const s = setup({ agentText: result(), gateOk: false });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  expect(loadTaskRecord("t", rec.runId, s.home)).toMatchObject({ state: "stopped", reason: "Gate still failing" });
});

test("retry: from verify after a Gate failure reaches done, keeping cost and session", () => {
  const s = setup({ agentText: result(), gateOk: false });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  s.deps.gate = () => ({ ok: true, output: "gate output", costUsd: 0, reason: "" });
  const out = advance(retry(loadTaskRecord("t", rec.runId, s.home), s.target, s.home, s.deps), s.target, s.home, s.deps);
  expect(out).toMatchObject({ outcome: "committed", state: "done", reason: undefined, sessionId: "s1", costUsd: 0.5 });
});

test("retry: from build with a now-valid saved result skips the agent", () => {
  const s = setup({ agentText: "not json" });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  expect(loadTaskRecord("t", rec.runId, s.home).state).toBe("stopped");
  writeFileSync(join(rec.runDir, "agent.json"), JSON.stringify({ is_error: false, result: "Done.", structured_output: JSON.parse(result()) }));
  s.deps.agent = () => {
    throw new Error("agent must not run");
  };
  const out = advance(retry(loadTaskRecord("t", rec.runId, s.home), s.target, s.home, s.deps), s.target, s.home, s.deps);
  expect(out).toMatchObject({ state: "done", summary: "did it" });
});

test("retry: refuses a Task that is not stopped, or whose worktree is gone", () => {
  const s = setup({ agentText: result() });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(() => retry(rec, s.target, s.home, s.deps)).toThrow("not stopped");
  advance(rec, s.target, s.home, s.deps); // delivered: the worktree is removed
  const done = loadTaskRecord("t", rec.runId, s.home);
  expect(() => retry(done, s.target, s.home, s.deps)).toThrow("not stopped");
  expect(() => retry({ ...done, state: "stopped", pr: undefined }, s.target, s.home, s.deps)).toThrow("worktree is gone");
});

test("ping: waiting, done and stopped ping with target, title, state and the link; PR beats the ticket URL", async () => {
  const s = setup({ agentText: result() });
  const sent: unknown[][] = [];
  s.deps.ping = async (...a) => (sent.push(a), []);
  s.target.notify = [{ kind: "toast", on: ["waiting", "done", "stopped"] }];
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.url = "https://gh/issues/5";
  advance(rec, s.target, s.home, s.deps);
  expect(sent).toEqual([[s.target.notify, "done", "t: Add a thing is done\nhttps://x/pr/1", "https://x/pr/1"]]);

  const w = setup({ agentText: result({ question: "which db?" }) });
  const sent2: unknown[][] = [];
  w.deps.ping = async (...a) => (sent2.push(a), []);
  w.target.notify = s.target.notify;
  const rec2 = start("t", w.target, "Add a thing", w.home, w.deps);
  rec2.task.url = "https://gh/issues/5";
  advance(rec2, w.target, w.home, w.deps);
  expect(sent2.map((a) => a.slice(1))).toEqual([["waiting", "t: Add a thing is waiting\nhttps://gh/issues/5", "https://gh/issues/5"]]);
  expect(String(sent2[0][2])).not.toContain("which db?");

  const g = setup({ agentText: result(), gateOk: false });
  const sent3: unknown[][] = [];
  g.deps.ping = async (...a) => (sent3.push(a), []);
  g.target.notify = s.target.notify;
  advance(start("t", g.target, "Add a thing", g.home, g.deps), g.target, g.home, g.deps);
  expect(sent3.map((a) => a[1])).toEqual(["stopped"]);
});

test("ping: a throwing, rejecting or partly failing ping is recorded and never stops the Task", async () => {
  for (const ping of [(() => { throw new Error("boom"); }) as Deps["ping"], (async () => { throw new Error("boom"); }) as Deps["ping"], (async () => ["ntfy: HTTP 500"]) as Deps["ping"]]) {
    const s = setup({ agentText: result() });
    s.deps.ping = ping;
    s.target.notify = [{ kind: "toast", on: ["done"] }];
    const rec = start("t", s.target, "Add a thing", s.home, s.deps);
    expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("committed");
    await flushPings();
    const saved = loadTaskRecord("t", rec.runId, s.home);
    expect(saved.state).toBe("done");
    expect(saved.pingError).toMatch(/boom|ntfy: HTTP 500/);
  }
});

test("status: lists Tasks that aren't done with state, age, title and what they wait for", () => {
  const s = setup({ agentText: result() });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  const t0 = Date.parse(rec.history[0].at);
  expect(statusLines(undefined, s.home, t0 + 2 * 3_600_000)).toEqual([`t ${rec.runId} intake 2h Add a thing (2h old) | last activity 2h ago: -> intake`]);
  saveTask({ ...rec, state: "build", history: [...rec.history, { state: "build", at: new Date(t0 + 3_600_000).toISOString() }] }, s.home);
  appendActivity(s.home, "t", `text ${rec.runId} Bash pnpm test`, new Date(t0 + 2 * 3_600_000 - 30_000));
  expect(statusLines("t", s.home, t0 + 2 * 3_600_000)).toEqual([`t ${rec.runId} build 1h Add a thing (2h old) | last activity 30s ago: Bash pnpm test`]);
  advance(rec, s.target, s.home, s.deps);
  expect(statusLines("t", s.home)).toEqual([]);
  expect(listTasks("t", s.home)).toHaveLength(1);
  saveTask({ ...rec, state: "waiting", waitingFor: { kind: "question", text: "which db?" } }, s.home);
  expect(statusLines("t", s.home)[0]).toContain("waiting for question: which db?");
});

function pickupSetup(issues: { number: number; body?: string }[], closed: number[] = []) {
  const s = setup({ agentText: result() });
  s.target.pickup = "label:ready-for-agent";
  s.target.intake = "github";
  s.deps.issues = () => issues.map((i) => ({ number: i.number, title: `T${i.number}`, body: i.body ?? "" }));
  s.deps.issueState = (_cwd, n) => (closed.includes(n) ? "CLOSED" : "OPEN");
  return s;
}

test("pickup: an issue with an open blocker is skipped until the blocker closes", () => {
  const closed: number[] = [];
  const s = pickupSetup([{ number: 2, body: "Blocked by #1, #7" }], closed);
  s.deps.issueState = (_cwd, n) => (closed.includes(n) ? "CLOSED" : "OPEN");
  expect(watchRound("t", s.target, s.home, s.deps).line).toContain("picked up none");
  closed.push(1);
  expect(watchRound("t", s.target, s.home, s.deps).line).toContain("picked up none");
  closed.push(7);
  expect(watchRound("t", s.target, s.home, s.deps).line).toContain("picked up #2");
  expect(listTasks("t", s.home).map((r) => r.state)).toEqual(["done"]);
});

test("pickup: room limits how many are started, oldest first", () => {
  const s = pickupSetup([{ number: 3 }, { number: 1 }, { number: 2 }]);
  const r = watchRound("t", s.target, s.home, s.deps, new Date(), 2);
  expect(r.line).toContain("picked up #1 #2");
  expect(r.started).toHaveLength(2);
  expect(watchRound("t", s.target, s.home, s.deps, new Date(), 0).line).toContain("picked up none");
});

test("pickup: an issue with an existing record is skipped, and two eligible ones run oldest first", () => {
  const s = pickupSetup([{ number: 3 }, { number: 1 }, { number: 2 }]);
  const seen: string[] = [];
  const load = s.deps.load;
  s.deps.load = (intake, ref, cwd) => (seen.push(ref), load(intake, ref, cwd));
  const old = start("t", s.target, "1", s.home, s.deps);
  old.state = "done";
  old.task.source = "github:1";
  saveTask(old, s.home);
  seen.length = 0;
  const { line } = watchRound("t", s.target, s.home, s.deps);
  expect(line).toContain("picked up #2 #3");
  expect(seen).toEqual(["2", "3"]);
});

test("interrupted: a record with a dead pid is stopped and stops blocking pickup; the current pid is left alone", () => {
  const s = pickupSetup([{ number: 5 }]);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(rec.pid).toBe(process.pid);
  expect(watchRound("t", s.target, s.home, s.deps).line).toContain("picked up none");
  expect(loadTaskRecord("t", rec.runId, s.home).state).toBe("intake");
  saveTask({ ...rec, pid: 2 ** 30 }, s.home);
  expect(watchRound("t", s.target, s.home, s.deps).line).toContain("picked up #5");
  const saved = loadTaskRecord("t", rec.runId, s.home);
  expect(saved.state).toBe("stopped");
  expect(saved.reason).toContain("interrupted");
  expect(saved.pid).toBeUndefined();
});

test("watch --until-idle: one idle round does not stop, two in a row do", () => {
  expect(shouldStopWatching(0)).toBe(false);
  expect(shouldStopWatching(1)).toBe(false);
  expect(shouldStopWatching(2)).toBe(true);
});

test("watch --until-idle: a round that did nothing is idle, a pickup round is not", () => {
  const s = pickupSetup([{ number: 1 }]);
  expect(watchRound("t", s.target, s.home, s.deps).idle).toBe(false);
  expect(watchRound("t", s.target, s.home, s.deps).idle).toBe(true);
});




const built = `require("fs").existsSync("a.txt") || process.exit(1)`; // fails on the base, passes once the build wrote a.txt
function sealSetup(sealerText: (files: string[]) => string, testBody: string) {
  const s = setup({ agentText: result() });
  const sealer = s.deps.agent;
  const seen: { cwd: string; prompt: string }[] = [];
  s.deps.agent = (opts) => {
    if (!opts.prompt.includes("acceptance tests")) return sealer(opts);
    seen.push({ cwd: opts.cwd, prompt: opts.prompt });
    writeFileSync(join(opts.cwd, "x.test.js"), testBody);
    return { ...agentRun(sealerText(["x.test.js"])), sessionId: "sealer" };
  };
  s.target = { ...s.target, sealed: { run: "node {files}", instructions: "put tests in the root", mutants: 10 } };
  return { ...s, seen };
}
const filesOf = (files: string[]) => JSON.stringify({ files });

test("seal: failing sealed tests are kept with hashes, then build runs; the scratch worktree is gone", () => {
  const s = sealSetup(filesOf, built);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  const out = advance(rec, s.target, s.home, s.deps);
  expect(out.outcome).toBe("committed");
  const saved = loadTaskRecord("t", rec.runId, s.home);
  expect(saved.history.map((h) => h.state)).toEqual(["intake", "seal", "build", "verify", "ship", "done"]);
  expect(saved.sealed).toEqual([{ path: "x.test.js", sha256: createHash("sha256").update(built).digest("hex") }]);
  expect(saved.sessionId).toBe("s1");
  expect(stripSealMarker(readFileSync(join(rec.runDir, "sealed", "x.test.js"))).toString("utf8")).toBe(built);
  expect(readFileSync(join(rec.runDir, "sealed.log"), "utf8")).toContain("node");
  expect(s.seen[0].prompt).toContain("put tests in the root");
  expect(s.seen[0].prompt).toContain("Add a thing");
  expect(existsSync(s.seen[0].cwd)).toBe(false);
  expect(git(s.repo, ["worktree", "list"])).not.toContain("-seal");
});

test("mutation: scored after verify without changing the outcome; mutants 0 skips it", () => {
  const s = sealSetup(filesOf, built);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("committed");
  const m = loadTaskRecord("t", rec.runId, s.home).mutation;
  expect(m).toBeDefined();
  expect(m!.planted).toBe(m!.caught + m!.survived.length);
  expect(git(s.repo, ["worktree", "list"]).trim().split("\n").filter((l) => /mutate|fresh/.test(l))).toEqual([]);
  const off = sealSetup(filesOf, built);
  off.target = { ...off.target, sealed: { ...off.target.sealed!, mutants: 0 } };
  const r2 = start("t", off.target, "Add a thing", off.home, off.deps);
  expect(advance(r2, off.target, off.home, off.deps).outcome).toBe("committed");
  expect(loadTaskRecord("t", r2.runId, off.home).mutation).toBeUndefined();
});

test("seal: sealed tests that pass on the base stop the Task", () => {
  const s = sealSetup(filesOf, "process.exit(0)");
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("stopped");
  expect(loadTaskRecord("t", rec.runId, s.home)).toMatchObject({ state: "stopped", reason: "sealed tests pass before any change, so they test nothing" });
  expect(existsSync(s.seen[0].cwd)).toBe(false);
});

test("seal: an invalid sealer result stops the Task", () => {
  for (const text of ["no json here", JSON.stringify({ files: [] }), filesOf(["missing.test.js"]), filesOf(["../outside.js"])]) {
    const s = sealSetup(() => text, "process.exit(1)");
    const rec = start("t", s.target, "Add a thing", s.home, s.deps);
    expect(advance(rec, s.target, s.home, s.deps).state).toBe("stopped");
    expect(existsSync(s.seen[0].cwd)).toBe(false);
  }
});

test("seal: no sealed config skips the state", () => {
  const s = setup({ agentText: result() });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  expect(rec.history.map((h) => h.state)).not.toContain("seal");
});


function verifySetup(testBody: string, repairRounds = 1) {
  const s = sealSetup(filesOf, testBody);
  const builder = s.deps.agent;
  const prompts: string[] = [];
  s.deps.agent = (opts) => {
    if (opts.resume) {
      prompts.push(opts.prompt);
      writeFileSync(join(opts.cwd, "fix.txt"), "f");
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "fix"]);
      return agentRun(result());
    }
    return builder(opts);
  };
  s.target = { ...s.target, caps: { ...s.target.caps, repairRounds } };
  const bodies: string[] = [];
  s.deps.deliver = (d) => (bodies.push(d.body), "https://x/pr/1");
  return { ...s, prompts, bodies };
}
const needsFix = `require("fs").existsSync("fix.txt") || process.exit(1) // SECRET_MARKER`;

test("verify: sealed tests that pass are committed and reported", () => {
  const s = verifySetup(needsFix);
  s.deps.agent = ((inner) => (opts) => {
    if (!opts.prompt.includes("acceptance tests")) writeFileSync(join(opts.cwd, "fix.txt"), "f"); // the build already satisfies them
    return inner(opts);
  })(s.deps.agent);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("committed");
  expect(git(s.repo, ["log", "--format=%s", `main..${rec.branch}`])).toContain("Add sealed acceptance tests");
  expect(git(s.repo, ["ls-tree", "-r", "--name-only", rec.branch])).toContain("x.test.js");
  expect(s.bodies[0]).toContain("## Sealed tests");
  expect(s.bodies[0]).toContain("`x.test.js`");
  expect(s.prompts).toEqual([]);
});

function mergeSetup(o: { merge: boolean; sealed: boolean; fails?: boolean; file?: string; hold?: string[] }) {
  const s = verifySetup(o.file ? `require("fs").existsSync(${JSON.stringify(o.file)}) || process.exit(1)` : needsFix);
  s.deps.agent = ((inner) => (opts) => {
    if (!opts.prompt.includes("acceptance tests")) writeFileSync(join(opts.cwd, o.file ?? "fix.txt"), o.file ? "{}" : "f");
    return inner(opts);
  })(s.deps.agent);
  if (!o.sealed) s.target = { ...s.target, sealed: undefined };
  s.target = { ...s.target, merge: o.merge, hold: o.hold ?? [] };
  const merges: string[] = [];
  const shas: string[] = [];
  s.deps.merge = (_repo, url, sha) => {
    merges.push(url);
    shas.push(sha);
    if (o.fails) throw new Error("not mergeable");
  };
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.source = "github:5";
  const out = advance(rec, s.target, s.home, s.deps);
  return { ...s, merges, shas, out };
}

test("merge: merges after passing sealed tests and says so", () => {
  const s = mergeSetup({ merge: true, sealed: true });
  expect(s.merges).toEqual(["https://x/pr/1"]);
  expect(s.shas).toEqual([s.out.head]);
  expect(s.out.head).toMatch(/^[0-9a-f]{40}$/);
  expect(s.out.merged).toBe(true);
  expect(s.posts.at(-1)!.text).toContain("merged");
  expect(JSON.parse(readFileSync(join(s.home, "ledger.jsonl"), "utf8").trim().split("\n").at(-1)!).merged).toBe(true);
});

test("merge: no merge without sealed tests or with merge false", () => {
  for (const o of [{ merge: true, sealed: false }, { merge: false, sealed: true }]) {
    const s = mergeSetup(o);
    expect(s.merges).toEqual([]);
    expect(s.out.state).toBe("done");
    expect(s.out.merged).toBeUndefined();
  }
});

test("merge: a risky change is delivered but held", () => {
  const s = mergeSetup({ merge: true, sealed: true, file: "package.json" });
  expect(s.merges).toEqual([]);
  expect(s.out).toMatchObject({ state: "done", pr: "https://x/pr/1", mergeHeld: "touches dependencies: package.json" });
  expect(s.out.merged).toBeUndefined();
  expect(s.posts.at(-1)!.text).toContain("merge held: touches dependencies: package.json");
  expect(JSON.parse(readFileSync(join(s.home, "ledger.jsonl"), "utf8").trim().split("\n").at(-1)!).mergeHeld).toBe("touches dependencies: package.json");
});

test("merge: a change to a Target hold file is delivered but held", () => {
  const s = mergeSetup({ merge: true, sealed: true, file: "held.json", hold: ["held.json"] });
  expect(s.merges).toEqual([]);
  expect(s.out).toMatchObject({ state: "done", pr: "https://x/pr/1", mergeHeld: "touches safety-critical files: held.json" });
  expect(s.out.merged).toBeUndefined();
});

test("merge: a failing merge leaves the Task done with mergeError", () => {
  const s = mergeSetup({ merge: true, sealed: true, fails: true });
  expect(s.out).toMatchObject({ state: "done", pr: "https://x/pr/1", mergeError: "not mergeable" });
  expect(s.out.merged).toBeUndefined();
});

test("builderName: .sealed. becomes .builder., then .builder-2.", () => {
  expect(builderName("test/a.sealed.test.ts", () => false)).toBe("test/a.builder.test.ts");
  expect(builderName("test/a.sealed.test.ts", (p) => p === "test/a.builder.test.ts")).toBe("test/a.builder-2.test.ts");
});

test("verify: a builder file at a sealed path is renamed and kept, the sealed tests run, the Task ships", () => {
  const s = verifySetup(built);
  s.deps.agent = ((inner) => (opts) => {
    if (!opts.prompt.includes("acceptance tests")) {
      writeFileSync(join(opts.cwd, "x.test.js"), "process.exit(0) // builder's own");
      writeFileSync(join(opts.cwd, "keep.sealed.txt"), "not at a sealed path");
    }
    return inner(opts);
  })(s.deps.agent);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("committed");
  const files = git(s.repo, ["ls-tree", "-r", "--name-only", rec.branch]);
  expect(files).toContain("x.test.builder.js");
  expect(files).toContain("keep.sealed.txt");
  expect(git(s.repo, ["show", `${rec.branch}:x.test.js`])).toBe(built.trim());
  expect(git(s.repo, ["show", `${rec.branch}:x.test.builder.js`])).toContain("builder's own");
  expect(s.bodies[0]).toContain("`x.test.builder.js`");
  expect(loadTaskRecord("t", rec.runId, s.home).renamedFiles).toEqual([{ from: "x.test.js", to: "x.test.builder.js" }]);
});

test("verify: the build and repair prompts reserve the .sealed. names", () => {
  const s = verifySetup(needsFix);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  expect(readFileSync(join(rec.runDir, "prompt.md"), "utf8")).toContain("reserved for lightsout's sealed tests");
  expect(s.prompts[0]).toContain("reserved for lightsout's sealed tests");
});

test("verify: a changed sealed file stops the Task", () => {
  const s = verifySetup(built);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  s.deps.agent = ((inner) => (opts) => {
    const r = inner(opts);
    if (!opts.prompt.includes("acceptance tests")) writeFileSync(join(rec.runDir, "sealed", "x.test.js"), "process.exit(0) // edited");
    return r;
  })(s.deps.agent);
  const out = advance(rec, s.target, s.home, s.deps);
  expect(out).toMatchObject({ state: "stopped", reason: "sealed file changed since sealing: x.test.js" });
});

test("verify: a failing sealed test gets a repair round with output but no test source", () => {
  const s = verifySetup(needsFix);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("committed");
  expect(s.prompts).toHaveLength(1);
  expect(s.prompts[0]).toContain("x.test.js"); // the failing output names the command
  expect(s.prompts[0]).not.toContain("SECRET_MARKER");
  expect(git(s.repo, ["ls-tree", "-r", "--name-only", rec.branch])).toContain("x.test.js");
  expect(git(s.repo, ["ls-tree", "-r", "--name-only", rec.branch])).toContain("fix.txt");
});

function gateRepair(repairText: string) {
  const s = setup({ agentText: result({ summary: "first", assumptions: [{ point: "p1", assumed: "a1", why: "w", risk: "low" }] }) });
  s.deps.gate = (o) => { o.repair("fix", "s1"); return { ok: true, output: "gate output", costUsd: 0, reason: "" }; };
  const bodies: string[] = [];
  s.deps.deliver = (d) => (bodies.push(d.body), "https://x/pr/1");
  const first = s.deps.agent;
  s.deps.agent = (opts) => (opts.resume ? agentRun(repairText) : first(opts));
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  return { rec, body: bodies[0] };
}

test("cost: a resumed session's running totals count once; a fresh session is not reduced; totals survive save/load", () => {
  const s = setup({ agentText: result() });
  const totals = [1, 3, 4];
  s.target.caps.maxBudgetUsd = 100;
  s.deps.gate = (o) => ({ ok: true, output: "gate output", costUsd: o.repair("fix", "s1").costUsd + o.repair("fix", "s1").costUsd, reason: "" });
  const first = s.deps.agent;
  s.deps.agent = (opts) => ({ ...(opts.resume ? agentRun(result()) : first(opts)), costUsd: totals.shift()! });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  expect(rec.costUsd).toBe(4);
  expect(loadTaskRecord("t", rec.runId, s.home).sessionCosts).toEqual({ s1: 4 });
  // a fresh session (no resume) is charged in full, whatever other sessions reported
  const fresh = start("t", s.target, "Other", s.home, s.deps);
  fresh.sessionCosts = { other: 10 };
  totals.push(2);
  s.deps.gate = () => ({ ok: true, output: "gate output", costUsd: 0, reason: "" });
  advance(fresh, s.target, s.home, s.deps);
  expect(fresh.costUsd).toBe(2);
});

test("budget: each call gets what is left of the Task cap; a resumed call gets its session's cost added back", () => {
  const s = setup({ agentText: result() });
  s.target.caps.maxBudgetUsd = 10;
  const budgets: number[] = [];
  s.deps.gate = (o) => { o.repair("fix", "s1"); return { ok: true, output: "gate output", costUsd: 0, reason: "" }; };
  const first = s.deps.agent;
  // build reports 2 (session s1); the resumed repair reports the running total 3
  s.deps.agent = (opts) => (budgets.push(opts.maxBudgetUsd), { ...(opts.resume ? agentRun(result()) : first(opts)), costUsd: opts.resume ? 3 : 2 });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  expect(budgets).toEqual([10, 8 + 2]); // 10 - 2 left, plus the 2 session s1 already spent
});

test("budget: each Gate repair round sees what the earlier rounds spent", () => {
  const s = setup({ agentText: result() });
  s.target.caps.maxBudgetUsd = 10;
  const budgets: number[] = [];
  s.deps.gate = (o) => { o.repair("fix", "s9"); o.repair("fix", "s8"); return { ok: true, output: "gate output", costUsd: 0, reason: "" }; };
  const first = s.deps.agent;
  // build 2, then two repairs in fresh sessions at 3 each
  s.deps.agent = (opts) => (budgets.push(opts.maxBudgetUsd), { ...(opts.resume ? agentRun(result()) : first(opts)), sessionId: opts.resume ?? "s1", costUsd: opts.resume ? 3 : 2 });
  const out = advance(start("t", s.target, "Add a thing", s.home, s.deps), s.target, s.home, s.deps);
  expect(budgets).toEqual([10, 8, 5]);
  expect(out.costUsd).toBe(8);
});

test("budget: a Task that has spent its cap stops without calling the agent, and a retry says so", () => {
  const s = setup({ agentText: result() });
  s.target.caps.maxBudgetUsd = 2;
  let calls = 0;
  const first = s.deps.agent;
  s.deps.agent = (opts) => (calls++, first(opts));
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.costUsd = 2.5;
  expect(advance(rec, s.target, s.home, s.deps)).toMatchObject({ state: "stopped", reason: "Task budget of $2 used up ($2.5 spent)" });
  expect(calls).toBe(0);
  const again = advance(retry(rec, s.target, s.home, s.deps), s.target, s.home, s.deps);
  expect(again.reason).toContain("Task budget of $2 used up ($2.5 spent); a retry keeps the cost already spent");
  expect(calls).toBe(0);
});

test("verify: a Gate repair round's summary and Assumptions replace the first build's", () => {
  const { rec, body } = gateRepair(result({ summary: "second", assumptions: [{ point: "p2", assumed: "a2", why: "w", risk: "high" }] }));
  expect(rec.summary).toBe("second");
  expect(rec.assumptions).toEqual([{ point: "p2", assumed: "a2", why: "w", risk: "high" }]);
  expect(body).toContain("second");
  expect(body).toContain("p2");
  expect(body).not.toContain("p1");
});

test("verify: an unparseable repair result keeps the previous summary and Assumptions", () => {
  const { rec, body } = gateRepair("no json here");
  expect(rec.summary).toBe("first");
  expect(rec.assumptions).toHaveLength(1);
  expect(body).toContain("p1");
});

test("verify: sealed tests still failing after the repair rounds stop the Task", () => {
  const s = verifySetup("process.exit(1)", 0);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps)).toMatchObject({ state: "stopped", reason: "sealed tests still failing after the repair rounds" });
});

test("retry: a Task that stopped in sealed repair and then passes ships without the failed round's summary", () => {
  const s = verifySetup(needsFix, 1);
  const builder = s.deps.agent;
  const failed = result({ summary: "I made no changes this round", assumptions: [{ point: "stale point", assumed: "x", why: "w", risk: "high" }] });
  s.deps.agent = (opts) => (opts.resume ? agentRun(failed) : builder(opts)); // the repair round changes nothing
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps)).toMatchObject({ state: "stopped", reason: "sealed tests still failing after the repair rounds" });
  writeFileSync(join(rec.worktree, "fix.txt"), "f"); // the person fixes it; no new agent run
  git(rec.worktree, ["add", "-A"]);
  git(rec.worktree, ["commit", "-q", "-m", "fix"]);
  const again = advance(retry(loadTaskRecord("t", rec.runId, s.home), s.target, s.home, s.deps), s.target, s.home, s.deps);
  expect(again.outcome).toBe("committed");
  const body = s.bodies[0];
  expect(body).not.toContain("I made no changes this round");
  expect(body).not.toContain("stale point");
  expect(body).toContain("Shipped on a retry");
  expect(body).toContain("sealed tests still failing after the repair rounds");
}, 30_000);

test("gitEnv points core.hooksPath at an empty folder", () => {
  const dir = tmp();
  git(dir, ["init", "-q"]);
  const p = git(dir, ["config", "core.hooksPath"]);
  expect(p).toBe(gitEnv.GIT_CONFIG_VALUE_1);
  expect(existsSync(p)).toBe(true);
});

test("agentEnv has no GitHub token, an empty gh config folder and no credential helper", async () => {
  vi.stubEnv("GH_TOKEN", "x");
  vi.stubEnv("GITHUB_TOKEN", "y");
  vi.stubEnv("GH_ENTERPRISE_TOKEN", "z");
  vi.resetModules();
  const { agentEnv, gitEnv: fresh } = await import("./git.ts");
  vi.unstubAllEnvs();
  expect((fresh as NodeJS.ProcessEnv).GH_TOKEN).toBe("x");
  expect(agentEnv.GH_TOKEN).toBeUndefined();
  expect(agentEnv.GITHUB_TOKEN).toBeUndefined();
  expect(agentEnv.GH_ENTERPRISE_TOKEN).toBeUndefined();
  expect(existsSync(agentEnv.GH_CONFIG_DIR!)).toBe(true);
  expect(readdirSync(agentEnv.GH_CONFIG_DIR!)).toEqual([]);
  expect(agentEnv.GIT_TERMINAL_PROMPT).toBe("0");
  const dir = tmp();
  git(dir, ["init", "-q"]);
  expect(execFileSync("git", ["config", "credential.helper"], { cwd: dir, env: agentEnv, encoding: "utf8" }).trim()).toBe("");
});

test("agentArgs disallows gh and git push", () => {
  const args = agentArgs({ model: "m", maxTurns: 1, maxBudgetUsd: 1 });
  expect(args).toContain("Bash(gh:*)");
  expect(args).toContain("Bash(git push:*)");
});

test("runCommands runs with agentEnv", () => {
  const r = runCommands(tmp(), [`node -e "console.log('dir=' + process.env.GH_CONFIG_DIR + ';tok=' + process.env.GH_TOKEN)"`]);
  expect(r.output).toContain(`dir=${agentEnv.GH_CONFIG_DIR};tok=undefined`);
});

test("advance: an agent that plants a hook or edits .git/config stops the Task, naming the path", () => {
  const plant = (write: (common: string) => void) => {
    const s = setup({ agentText: result() });
    const rec = start("t", s.target, "Add a thing", s.home, s.deps);
    const inner = s.deps.agent;
    s.deps.agent = (opts) => {
      write(join(s.repo, ".git"));
      return inner(opts);
    };
    return advance(rec, s.target, s.home, s.deps);
  };
  const hook = plant((c) => writeFileSync(join(c, "hooks", "pre-push"), "#!/bin/sh\n"));
  expect(hook.outcome).toBe("failed");
  expect(hook.reason).toContain("pre-push");
  const cfg = plant((c) => appendFileSync(join(c, "config"), "[alias]\n\tx = !echo\n"));
  expect(cfg.state).toBe("stopped");
  expect(cfg.reason).toContain("config");
  const planted = join(gitEnv.GIT_CONFIG_VALUE_1, "pre-commit");
  try {
    expect(plant(() => writeFileSync(planted, "#!/bin/sh\n")).reason).toContain("pre-commit");
  } finally {
    rmSync(planted, { force: true });
  }
});

test("advance: the plan call gets no schema, the build call gets the result schema", () => {
  const s = setup({ agentText: result() });
  s.target.planGate = true;
  const seen: { plan?: boolean; jsonSchema?: object }[] = [];
  const inner = s.deps.agent;
  s.deps.agent = (opts) => {
    seen.push({ plan: opts.plan, jsonSchema: opts.jsonSchema });
    return opts.plan ? agentRun("the plan") : inner(opts);
  };
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.source = "github:1";
  advance(rec, s.target, s.home, s.deps);
  expect(seen[0]).toEqual({ plan: true, jsonSchema: undefined });
  advance(resume(rec, s.target, "LGTM", s.home, s.deps), s.target, s.home, s.deps);
  expect(seen.some((c) => !c.plan && c.jsonSchema === resultJsonSchema)).toBe(true);
});


test("the Target's plugins reach every agent call", () => {
  const s = setup({ agentText: result() });
  const seen: (string[] | undefined)[] = [];
  s.deps.agent = (opts) => {
    seen.push(opts.plugins);
    return agentRun(result());
  };
  const target = { ...s.target, plugins: ["/plugins/mine"] };
  advance(start("t", target, "Add a thing", s.home, s.deps), target, s.home, s.deps);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every((p) => p?.[0] === "/plugins/mine")).toBe(true);
});

// ADR 0014: sync with the base before verify.
const notZzz = `const t = require("fs").existsSync("a.txt") && require("fs").readFileSync("a.txt", "utf8"); (t && t !== "zzz") || process.exit(1)`;
function syncSetup(o: { sealBody?: string; afterPush?: (repo: string) => void; origin?: boolean; delivery?: "commit" | "pr"; repairRounds?: number; baseMoves?: (repo: string) => void; repair?: (cwd: string) => void; repairText?: string; onGate?: (repo: string, n: number) => void }) {
  const s = sealSetup(filesOf, o.sealBody ?? built);
  const bodies: string[] = [];
  s.deps.deliver = (d) => (bodies.push(d.body), "https://x/pr/1");
  s.target = { ...s.target, merge: true, delivery: o.delivery ?? "pr", caps: { ...s.target.caps, repairRounds: o.repairRounds ?? 1 } };
  const origin = join(tmp(), "origin.git");
  if (o.origin) {
    git(s.repo, ["clone", "-q", "--bare", s.repo, origin]);
    git(s.repo, ["remote", "add", "origin", origin]);
    git(s.repo, ["fetch", "-q", "origin"]);
  }
  const agent = s.deps.agent;
  const repairs: string[] = [];
  const reviews: string[] = [];
  s.deps.agent = (opts) => {
    if (opts.prompt.includes("reviewing a pull request")) {
      reviews.push(opts.prompt);
      return agentRun(JSON.stringify({ verdict: "approve", notes: "" }));
    }
    if (!opts.prompt.includes("merge conflicts")) return agent(opts);
    repairs.push(opts.prompt);
    o.repair?.(opts.cwd);
    return agentRun(o.repairText ?? result());
  };
  const gateSaw: boolean[] = [];
  const gateRounds: number[] = [];
  s.deps.gate = (g) => {
    gateSaw.push(existsSync(join(g.cwd, "b.test.ts")));
    gateRounds.push(g.rounds);
    o.onGate?.(s.repo, gateSaw.length);
    return { ok: true, output: "gate output", costUsd: 0, reason: "" };
  };
  const merges: string[] = [];
  s.deps.merge = (_r, url) => void merges.push(url);
  const configBefore = readFileSync(join(s.repo, ".git", "config"), "utf8");
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.source = "text:x";
  o.baseMoves?.(s.repo);
  if (o.origin) git(s.repo, ["push", "-q", "origin", "main"]);
  o.afterPush?.(s.repo);
  const out = advance(rec, s.target, s.home, s.deps);
  const configAfter = readFileSync(join(s.repo, ".git", "config"), "utf8");
  return { ...s, bodies, origin, out, merges, reviews, repairs, gateSaw, gateRounds, configSame: configBefore === configAfter };
}
const baseAdds = (name: string, text = "x") => (repo: string) => {
  writeFileSync(join(repo, name), text);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", `base adds ${name}`]);
};

test("sync: a moved base is merged before the Gate; the files it gained are no false removed tests", () => {
  const s = syncSetup({ origin: true, baseMoves: baseAdds("b.test.ts") });
  expect(s.out).toMatchObject({ state: "done", merged: true, mergeHeld: undefined });
  expect(s.gateSaw).toEqual([true]);
  expect(s.merges).toEqual(["https://x/pr/1"]);
  expect(s.out.syncedBase).toBe(git(s.repo, ["rev-parse", "origin/main"]));
  expect(git(s.repo, ["ls-tree", "-r", "--name-only", s.out.branch])).toContain("b.test.ts");
  expect(s.configSame).toBe(true);
});

test("sync: a conflict the agent resolves still merges, and the PR lists the files", () => {
  const s = syncSetup({
    sealBody: notZzz, baseMoves: baseAdds("a.txt", "zzz"),
    repair: (cwd) => {
      writeFileSync(join(cwd, "a.txt"), "both");
      git(cwd, ["add", "a.txt"]);
      git(cwd, ["commit", "-q", "--no-edit"]);
    },
  });
  expect(s.repairs).toHaveLength(1);
  expect(s.repairs[0]).toContain("a.txt");
  expect(s.repairs[0]).toContain("both sides' intent");
  expect(s.out).toMatchObject({ state: "done", merged: true, resolvedFiles: ["a.txt"] });
  expect(s.out.mergeHeld).toBeUndefined();
  expect(s.bodies[0]).toContain("resolved merge conflicts");
  expect(s.bodies[0]).toContain("`a.txt`");
  expect(s.gateRounds).toEqual([0]); // the conflict round used the one repair round
});

test("sync: a conflict round's result does not replace the build's summary", () => {
  const s = syncSetup({
    sealBody: notZzz, baseMoves: baseAdds("a.txt", "zzz"),
    repairText: result({ summary: "Resolved the merge conflict in a.txt", assumptions: [{ point: "p", assumed: "a", why: "w", risk: "low" }] }),
    repair: (cwd) => {
      writeFileSync(join(cwd, "a.txt"), "both");
      git(cwd, ["add", "a.txt"]);
      git(cwd, ["commit", "-q", "--no-edit"]);
    },
  });
  expect(s.out).toMatchObject({ state: "done", summary: "did it", resolvedFiles: ["a.txt"] });
  expect(s.out.repairedResult).toBeUndefined();
  expect(s.bodies[0]).toContain("did it");
  expect(s.bodies[0]).not.toContain("Resolved the merge conflict");
  expect(s.bodies[0]).toContain("`a.txt`");
});

test("sync: conflicts left unresolved stop the Task, naming the files", () => {
  const s = syncSetup({ sealBody: notZzz, baseMoves: baseAdds("a.txt", "zzz"), repair: () => {} });
  expect(s.out.state).toBe("stopped");
  expect(s.out.reason).toContain("a.txt");
  expect(s.out.reason).toContain("unresolved");
  expect(s.gateSaw).toEqual([]);
  expect(git(s.out.worktree, ["status", "--porcelain"])).not.toContain("UU");
});

test("sync: with no repair rounds a conflict stops the Task", () => {
  const s = syncSetup({ repairRounds: 0, sealBody: notZzz, baseMoves: baseAdds("a.txt", "zzz") });
  expect(s.out.state).toBe("stopped");
  expect(s.out.reason).toContain("a.txt");
  expect(s.repairs).toEqual([]);
});

test("sync: a base that keeps moving goes back to verify twice, then ships with auto-merge held", () => {
  const s = syncSetup({ onGate: (repo) => git(repo, ["commit", "-q", "--allow-empty", "-m", "moved"]) });
  expect(s.gateSaw).toHaveLength(3);
  expect(s.out).toMatchObject({ state: "done", mergeHeld: "base kept moving during verify", resyncs: 2 });
  expect(s.merges).toEqual([]);
  expect(s.reviews).toEqual([]); // ADR 0016: a sync hold gets no reviewer
  expect(s.out.history.map((h) => h.state)).toEqual(["intake", "seal", "build", "verify", "ship", "verify", "ship", "verify", "ship", "done"]);
});

test("sync: a failed fetch verifies on the base it has, says so in the PR, and holds auto-merge", () => {
  const f = syncSetup({
    origin: true,
    afterPush: (repo) => git(repo, ["remote", "set-url", "origin", join(tmp(), "gone.git")]),
  });
  expect(f.out.state).toBe("done");
  expect(f.gateSaw).toEqual([false]);
  expect(f.out.mergeHeld).toMatch(/^not synced with the base: /);
  expect(f.bodies[0]).toMatch(/not synced with the base: /);
  expect(f.merges).toEqual([]);
  expect(f.reviews).toEqual([]);
});

test("sync: a commit-delivery Target with no origin syncs with its local base", () => {
  const s = syncSetup({ delivery: "commit", baseMoves: baseAdds("b.test.ts") });
  expect(s.out).toMatchObject({ state: "done", outcome: "committed" });
  expect(s.gateSaw).toEqual([true]);
  expect(git(s.repo, ["ls-tree", "-r", "--name-only", s.out.branch])).toContain("b.test.ts");
});

test("the git fingerprint ignores branch upstream entries but not config that runs code", () => {
  const dir = tmp();
  git(dir, ["init", "-q"]);
  const before = gitCodeFingerprint(dir);
  git(dir, ["config", "branch.topic.remote", "origin"]);
  git(dir, ["config", "branch.topic.merge", "refs/heads/topic"]);
  expect(fingerprintDiff(before, gitCodeFingerprint(dir))).toEqual([]);
  git(dir, ["config", "--unset", "branch.topic.remote"]);
  git(dir, ["config", "--remove-section", "branch.topic"]);
  expect(fingerprintDiff(before, gitCodeFingerprint(dir))).toEqual([]);
  for (const [k, v] of [["core.hooksPath", "x"], ["core.fsmonitor", "x"], ["core.sshCommand", "x"], ["alias.st", "!x"], ["filter.f.clean", "x"]]) {
    git(dir, ["config", k, v]);
    expect(fingerprintDiff(before, gitCodeFingerprint(dir))).toHaveLength(1);
    git(dir, ["config", "--unset", k]);
    expect(fingerprintDiff(before, gitCodeFingerprint(dir))).toEqual([]);
  }
  git(dir, ["config", "branch.topic.remote", "origin"]);
  git(dir, ["config", "core.hooksPath", "x"]);
  expect(fingerprintDiff(before, gitCodeFingerprint(dir))).toHaveLength(1);
  writeFileSync(join(dir, ".git", "hooks", "pre-commit"), "#!/bin/sh\n");
  expect(fingerprintDiff(before, gitCodeFingerprint(dir)).length).toBe(2);
});

test("the git fingerprint sees a code-running key hidden on a branch header's line", () => {
  const dir = tmp();
  git(dir, ["init", "-q"]);
  const before = gitCodeFingerprint(dir);
  // Git reads this one line as two sections, so it sets core.hooksPath.
  appendFileSync(join(dir, ".git", "config"), '[branch "a"][core]hooksPath = /elsewhere/hooks\n');
  expect(git(dir, ["config", "--file", join(dir, ".git", "config"), "core.hooksPath"])).toBe("/elsewhere/hooks");
  expect(fingerprintDiff(before, gitCodeFingerprint(dir))).toHaveLength(1);
});

function freshSetup(fixes: boolean) {
  const s = setup({ agentText: result(), commit: false });
  s.target = { ...s.target, gate: [`node -e "require('fs').existsSync('inbox/f.md') || process.exit(1)"`] };
  const prompts: string[] = [];
  s.deps.agent = (opts) => {
    if (opts.resume) {
      prompts.push(opts.prompt);
      if (fixes) git(opts.cwd, ["add", "-f", "inbox/f.md"]), git(opts.cwd, ["commit", "-q", "-m", "fix"]);
      return agentRun(result());
    }
    mkdirSync(join(opts.cwd, "inbox"));
    writeFileSync(join(opts.cwd, ".gitignore"), "inbox/\n");
    writeFileSync(join(opts.cwd, "inbox", "f.md"), "x");
    git(opts.cwd, ["add", "-A"]);
    git(opts.cwd, ["commit", "-q", "-m", "work"]);
    return agentRun(result());
  };
  const bodies: string[] = [];
  s.deps.deliver = (d) => (bodies.push(d.body), "https://x/pr/1");
  return { ...s, prompts, bodies };
}

test("fresh: a gitignored fixture fails the clean run, names the file, and the temporary worktree is gone", () => {
  const s = freshSetup(false);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  const out = advance(rec, s.target, s.home, s.deps);
  expect(out.state).toBe("stopped");
  expect(out.reason).toContain("inbox/");
  expect(s.prompts).toHaveLength(1);
  expect(s.prompts[0]).toContain("inbox/");
  expect(git(s.repo, ["worktree", "list"])).not.toContain("lightsout-fresh");
});

test("fresh: the repair round can fix it, and the PR says the clean checkout passed", () => {
  const s = freshSetup(true);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("committed");
  expect(s.bodies[0]).toContain("clean checkout");
  expect(git(s.repo, ["worktree", "list"])).not.toContain("lightsout-fresh");
});

test("fresh: a normal build passes both runs without a repair round", () => {
  const s = setup({ agentText: result() });
  s.target = { ...s.target, setup: ["node -e \"1\""], gate: ["node -e \"require('fs').existsSync('a.txt') || process.exit(1)\""] };
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("committed");
  expect(git(s.repo, ["worktree", "list"])).not.toContain("lightsout-fresh");
});

function privateSetup(script: string) {
  const s = setup({ agentText: result() });
  const dir = mkdtempSync(join(tmpdir(), "lightsout-pc-"));
  const file = join(dir, "check.cjs");
  writeFileSync(file, script);
  s.target = { ...s.target, privateCheck: `node "${file}"` };
  const prompts: string[] = [];
  const inner = s.deps.agent;
  s.deps.agent = (opts) => (opts.resume ? (prompts.push(opts.prompt), commitFile(opts.cwd, "repaired.txt"), agentRun(result())) : inner(opts));
  const bodies: string[] = [];
  s.deps.deliver = (d) => (bodies.push(d.body), "https://x/pr/1");
  return { ...s, prompts, bodies, dir };
}
function commitFile(cwd: string, name: string) {
  writeFileSync(join(cwd, name), "x");
  git(cwd, ["add", "-A"]);
  git(cwd, ["commit", "-q", "-m", "repair"]);
}
const exitWith = (code: number) => `console.log("seen " + !!process.env.LIGHTSOUT_BASE + " " + (process.env.LIGHTSOUT_SEALED_RUN === "")); console.log("last line"); process.exit(${code});`;
const repairOnce = `if (require("fs").existsSync("repaired.txt")) process.exit(0); console.log("fix the style"); process.exit(1);`;

test("private check: exit 0 ships and the PR says so; the check sees its environment", () => {
  const s = privateSetup(exitWith(0));
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("committed");
  expect(s.bodies[0]).toContain("private check accepted");
  expect(readFileSync(join(rec.runDir, "fresh.log"), "utf8")).toContain("seen true true");
});

test("private check: exit 1 gets one repair round, then ships when it passes", () => {
  const s = privateSetup(repairOnce);
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  expect(advance(rec, s.target, s.home, s.deps).outcome).toBe("committed");
  expect(s.prompts).toHaveLength(1);
  expect(s.prompts[0]).toContain("private check");
  expect(s.prompts[0]).toContain("fix the style");
  expect(s.prompts[0]).not.toContain("not in the commit");
});

test("private check: exit 1 that stays 1 stops the Task after one round", () => {
  const s = privateSetup(exitWith(1));
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  const out = advance(rec, s.target, s.home, s.deps);
  expect(out.state).toBe("stopped");
  expect(s.prompts).toHaveLength(1);
  expect(s.bodies).toHaveLength(0);
});

test.each([2, 3])("private check: exit %i stops the Task without a PR", (code) => {
  const s = privateSetup(exitWith(code));
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  const out = advance(rec, s.target, s.home, s.deps);
  expect(out.state).toBe("stopped");
  expect(out.reason).toBe("private check refused: last line");
  expect(s.prompts).toHaveLength(0);
  expect(s.bodies).toHaveLength(0);
});

test("private check: a missing program stops the Task without a PR", () => {
  const s = privateSetup("");
  s.target = { ...s.target, privateCheck: "lightsout-no-such-program-xyz" };
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  const out = advance(rec, s.target, s.home, s.deps);
  expect(out.state).toBe("stopped");
  expect(out.reason).toContain("private check refused");
  expect(s.bodies).toHaveLength(0);
});

function limitStopped(reason: string, limitRetries?: number) {
  const s = setup({ agentText: result(), gateOk: false });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  rec.task.source = "github:82";
  advance(rec, s.target, s.home, s.deps);
  const stopped = loadTaskRecord("t", rec.runId, s.home);
  saveTask({ ...stopped, reason, limitRetries }, s.home);
  s.deps.gate = () => ({ ok: true, output: "gate output", costUsd: 0, reason: "" });
  const at = Date.parse(stopped.history.at(-1)!.at);
  return { s, rec, at };
}

test("watch: a usage-limit stop is retried after 60 minutes and counted", () => {
  const { s, rec, at } = limitStopped("agent error: You've hit your 5-hour limit · resets 3am");
  expect(watchRound("t", s.target, s.home, s.deps, new Date(at + 10 * 60_000)).line).not.toContain("retried");
  expect(loadTaskRecord("t", rec.runId, s.home).state).toBe("stopped");
  const { line } = watchRound("t", s.target, s.home, s.deps, new Date(at + 61 * 60_000));
  expect(line).toContain("retried #82");
  expect(loadTaskRecord("t", rec.runId, s.home)).toMatchObject({ state: "done", autoRetries: 1 });
});

test("watch: no usage-limit retry at 5 retries, or for another reason", () => {
  const a = limitStopped("agent error: You've hit your 5-hour limit", 5);
  watchRound("t", a.s.target, a.s.home, a.s.deps, new Date(a.at + 3 * 3_600_000));
  expect(loadTaskRecord("t", a.rec.runId, a.s.home).state).toBe("stopped");
  const b = limitStopped("Gate still failing");
  watchRound("t", b.s.target, b.s.home, b.s.deps, new Date(b.at + 3 * 3_600_000));
  expect(loadTaskRecord("t", b.rec.runId, b.s.home).state).toBe("stopped");
});

test("watch: a network stop is retried after 10 minutes and counted in autoRetries", () => {
  const { s, rec, at } = limitStopped("delivery failed: fatal: unable to access 'https://github.com/x': Could not resolve host: github.com");
  expect(watchRound("t", s.target, s.home, s.deps, new Date(at + 5 * 60_000)).line).not.toContain("retried");
  expect(loadTaskRecord("t", rec.runId, s.home).state).toBe("stopped");
  expect(watchRound("t", s.target, s.home, s.deps, new Date(at + 15 * 60_000)).line).toContain("retried #82");
  expect(loadTaskRecord("t", rec.runId, s.home)).toMatchObject({ state: "done", autoRetries: 1 });
});

test("watch: no network retry at autoRetries 5, an old limitRetries 5, or after the repair rounds", () => {
  for (const reason of ["agent error: ENOTFOUND", "Gate still failing after the repair rounds: ECONNRESET"]) {
    const a = limitStopped(reason, 5);
    watchRound("t", a.s.target, a.s.home, a.s.deps, new Date(a.at + 3 * 3_600_000));
    expect(loadTaskRecord("t", a.rec.runId, a.s.home).state).toBe("stopped");
  }
  const c = limitStopped("Gate still failing after the repair rounds");
  watchRound("t", c.s.target, c.s.home, c.s.deps, new Date(c.at + 3 * 3_600_000));
  expect(loadTaskRecord("t", c.rec.runId, c.s.home).state).toBe("stopped");
});

test("build: a failed resumed call keeps the reply and session, so a retry resumes with the reply", () => {
  const s = setup({ agentText: result({ question: "which db?" }) });
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  s.deps.agent = () => ({ ...agentRun(""), ok: false, reason: "usage limit reached", sessionId: undefined });
  const failed = advance(resume(rec, s.target, "use sqlite", s.home, s.deps), s.target, s.home, s.deps);
  expect(failed.state).toBe("stopped");
  const seen: { prompt: string; resume?: string }[] = [];
  s.deps.agent = (opts) => {
    seen.push({ prompt: opts.prompt, resume: opts.resume });
    return agentRun(result());
  };
  const out = advance(retry(loadTaskRecord("t", rec.runId, s.home), s.target, s.home, s.deps), s.target, s.home, s.deps);
  expect(out.state).toBe("done");
  expect(seen).toHaveLength(1);
  expect(seen[0].resume).toBe("s1");
  expect(seen[0].prompt).toContain("use sqlite");
});

test("verify: a repair round that commits an LF file as CRLF delivers it with LF", () => {
  const s = setup({ agentText: result() });
  writeFileSync(join(s.repo, "f.txt"), "one\ntwo\n");
  git(s.repo, ["add", "-A"]);
  git(s.repo, ["commit", "-q", "-m", "add f"]);
  s.deps.gate = (o) => { o.repair("fix", "s1"); return { ok: true, output: "gate output", costUsd: 0, reason: "" }; };
  const first = s.deps.agent;
  s.deps.agent = (opts) => {
    if (!opts.resume) return first(opts);
    writeFileSync(join(opts.cwd, "f.txt"), "one\r\ntwo\r\nthree\r\n");
    git(opts.cwd, ["add", "-A"]);
    git(opts.cwd, ["commit", "-q", "-m", "repair"]);
    return agentRun(result());
  };
  const rec = start("t", s.target, "Add a thing", s.home, s.deps);
  advance(rec, s.target, s.home, s.deps);
  expect(git(s.repo, ["show", `${rec.branch}:f.txt`])).toBe("one\ntwo\nthree"); // git() trims the final newline
});
