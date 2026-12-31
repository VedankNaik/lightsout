// Acceptance tests: a Task interrupted between PR creation and `done` finishes on `retry` with the same PR.
// Covers: the record on disk already holding the PR right after delivery (seen from the merge call and from the held-PR review,
// both of which run before `done` is saved); `retry` of a Task whose worktree is gone but whose PR exists; the retried Task not
// creating a second PR and merging the first; a normal run keeping its result.
// NOT covered: looking up an open PR for the branch before `gh pr create` (needs the real `gh`; its Deps/delivery interface is not
// fixed by the Task), a PR already merged on GitHub, Azure PRs, the PR body text, status comments, pings, and a crash before delivery.
// The crash is simulated by taking the record file as it is on disk at the moment the run reaches the merge (or the review) and
// putting it back as an interrupted Task: stopped from `ship`, no process, worktree already removed.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { advance, retry, start, type Deps } from "./run.ts";
import { listTasks } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const run = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
const PR = "https://github.com/acme/widgets/pull/41";

function make(opts: { hold?: string[]; deliver?: Deps["deliver"]; onMerge?: () => void; onReview?: () => void; home?: string; repo?: string }) {
  const repo = opts.repo ?? tmp();
  if (!opts.repo) {
    git(repo, ["init", "-q", "-b", "main"]);
    git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  }
  const home = opts.home ?? tmp();
  const merges: string[] = [];
  const delivers: string[] = [];
  const deps: Deps = {
    agent: (a) => {
      if (JSON.stringify(a.jsonSchema ?? {}).includes('"verdict"')) {
        opts.onReview?.();
        return run(JSON.stringify({ verdict: "approve", notes: "fine" }));
      }
      if (a.prompt.includes("acceptance tests")) {
        writeFileSync(join(a.cwd, "x.test.js"), `require("fs").existsSync("src/feature.txt") || process.exit(1)`);
        return run(JSON.stringify({ files: ["x.test.js"] }));
      }
      mkdirSync(dirname(join(a.cwd, "src/feature.txt")), { recursive: true });
      writeFileSync(join(a.cwd, "src/feature.txt"), "feature\n");
      git(a.cwd, ["add", "-A"]);
      git(a.cwd, ["commit", "-q", "-m", "work"]);
      return run(JSON.stringify({ summary: "did it", assumptions: [] }));
    },
    gate: () => ({ ok: true, output: "all green", costUsd: 0, reason: "" }),
    deliver: (d) => { delivers.push(d.branch); return (opts.deliver ?? (() => PR))(d); },
    merge: (_r, url) => { opts.onMerge?.(); merges.push(url); },
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: true, hold: opts.hold ?? [], sealed: { run: "node {files}" }, notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 } } as unknown as Target;
  return { repo, home, merges, delivers, deps, target };
}

const recordFile = (home: string, runId: string) => join(home, "tasks", "t", `${runId}.json`);

/** Run a Task to `done`, noting the record file's text each time `watch` is called. Returns what was on disk then. */
function crashAt(kind: "merge" | "review") {
  let home = "";
  let runId = "";
  const seen: string[] = [];
  const note = () => seen.push(readFileSync(recordFile(home, runId), "utf8"));
  const m = make({ hold: kind === "review" ? ["src/feature.txt"] : [], onMerge: kind === "merge" ? note : undefined, onReview: kind === "review" ? note : undefined });
  home = m.home;
  const rec = start("t", m.target, "Add a feature", home, m.deps);
  runId = rec.runId;
  const out = advance(rec, m.target, home, m.deps);
  return { m, out, seen, runId, home };
}

/** Put the record back as a crash leaves it: the text of `snapshot`, its process gone, marked stopped from `ship`. */
function interrupted(snapshot: string, home: string, runId: string) {
  const raw = JSON.parse(snapshot);
  expect(raw.state).toBe("ship"); // the snapshot is of a Task still in ship
  raw.state = "stopped";
  raw.reason = "interrupted: the process died";
  raw.pid = undefined;
  raw.host = undefined;
  raw.mergePending = undefined;
  raw.history.push({ state: "stopped", at: new Date().toISOString() });
  writeFileSync(recordFile(home, runId), JSON.stringify(raw, null, 2));
  return listTasks("t", home).find((r) => r.runId === runId)!;
}

test("control: an uninterrupted Task delivers once, merges that PR and ends done", () => {
  const m = make({});
  const rec = start("t", m.target, "Add a feature", m.home, m.deps);
  const out = advance(rec, m.target, m.home, m.deps);
  expect(out.state).toBe("done");
  expect(out.pr).toBe(PR);
  expect(m.delivers).toHaveLength(1);
  expect(m.merges).toEqual([PR]);
  expect(out.merged).toBe(true);
});

test("the record on disk holds the PR before the merge is attempted", () => {
  const c = crashAt("merge");
  expect(c.out.state).toBe("done");
  expect(c.seen).toHaveLength(1);
  expect(JSON.parse(c.seen[0]).pr).toBe(PR);
});

test("a held PR already has its PR on disk when the reviewer runs", () => {
  const c = crashAt("review");
  expect(c.seen).toHaveLength(1);
  expect(JSON.parse(c.seen[0]).pr).toBe(PR);
});

test("retry of a delivered Task whose worktree is gone is accepted", () => {
  const c = crashAt("merge");
  const rec = interrupted(c.seen[0], c.home, c.runId);
  expect(existsSync(rec.worktree)).toBe(false); // removed after delivery, before the merge
  expect(() => retry(rec, c.m.target, c.home, c.m.deps)).not.toThrow();
  expect(rec.state).toBe("ship");
});

test("an interrupted Task finishes on retry with the same PR, without a second delivery", () => {
  const c = crashAt("merge");
  const rec = interrupted(c.seen[0], c.home, c.runId);
  // gh would refuse a second PR for the branch; a build that delivers again gets a different URL or an error.
  const again = make({ home: c.home, repo: c.m.repo, deliver: () => { throw new Error("a pull request for this branch already exists"); } });
  retry(rec, again.target, again.home, again.deps);
  const out = advance(rec, again.target, again.home, again.deps);
  expect(out.state).toBe("done");
  expect(out.reason).toBeUndefined();
  expect(out.pr).toBe(PR);
  expect(again.delivers).toEqual([]);
  expect(again.merges).toEqual([PR]);
  expect(out.merged).toBe(true);
});

test("worst case: a retry never ends on a different PR than the one delivered", () => {
  const c = crashAt("merge");
  const rec = interrupted(c.seen[0], c.home, c.runId);
  const again = make({ home: c.home, repo: c.m.repo, deliver: () => "https://github.com/acme/widgets/pull/99" });
  retry(rec, again.target, again.home, again.deps);
  const out = advance(rec, again.target, again.home, again.deps);
  expect(out.pr).toBe(PR);
  expect(again.merges).not.toContain("https://github.com/acme/widgets/pull/99");
  expect(listTasks("t", c.home).find((r) => r.runId === c.runId)?.pr).toBe(PR);
});
