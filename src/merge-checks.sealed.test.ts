// Acceptance tests for "auto-merge waits for the PR's CI". They drive the real mergePr and the real
// run/watch flow with a fake `gh` (child_process is intercepted for the "gh" program only).
// Not covered: the exact gh flags or output format used to read checks (the fake answers both --json and
// plain text), the name of any new record field (only mergeError and merged are read), a code host
// provider taking over the checks function (#171), Azure PRs, and real waiting time (time is passed in).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";

type Check = { name: string; bucket: "pass" | "fail" | "pending" | "skipping" | "cancel" };
const gh = vi.hoisted(() => ({ calls: [] as string[][], checks: [] as unknown[] | "none" | "unreadable" }));

vi.mock("node:child_process", async (orig) => {
  const real = await orig<typeof import("node:child_process")>();
  const fail = (message: string, status: number, stdout = "", stderr = "") => Object.assign(new Error(message), { status, stdout, stderr });
  return {
    ...real,
    execFileSync: ((file: string, args: string[], opts: unknown) => {
      if (file !== "gh") return (real.execFileSync as any)(file, args, opts);
      gh.calls.push(args);
      if (args[0] === "pr" && args[1] === "checks") {
        if (gh.checks === "none") throw fail("no checks", 1, "", "no checks reported on the 'x' branch");
        if (gh.checks === "unreadable") throw fail("boom", 1, "", "HTTP 502: Bad Gateway");
        const cs = gh.checks as Check[];
        const stdout = args.includes("--json")
          ? JSON.stringify(cs.map((c) => ({ name: c.name, bucket: c.bucket, state: { pass: "SUCCESS", fail: "FAILURE", pending: "PENDING", skipping: "SKIPPED", cancel: "CANCELLED" }[c.bucket], link: "https://ci/1" })))
          : cs.map((c) => `${c.name}\t${c.bucket}\t1m\thttps://ci/1`).join("\n");
        const code = cs.some((c) => c.bucket === "fail") ? 1 : cs.some((c) => c.bucket === "pending") ? 8 : 0;
        if (code) throw fail("checks", code, stdout, "");
        return stdout;
      }
      return "";
    }) as unknown,
  };
});

const { git } = await import("./git.ts");
const { mergePr } = await import("./delivery.ts");
const { advance, start, watchRound } = await import("./run.ts");
const { loadTaskRecord } = await import("./task.ts");
const { Target } = await import("./config.ts");
type Deps = import("./run.ts").Deps;

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});
beforeEach(() => {
  gh.calls = [];
  gh.checks = [];
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const run = (text: string) => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
const merged = () => gh.calls.filter((a) => a[0] === "pr" && a[1] === "merge");

function ship(extra: Record<string, unknown> = {}) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), `require("fs").existsSync("a.txt") || process.exit(1)`);
        return { ...run(JSON.stringify({ files: ["x.test.js"] })), sessionId: "sealer" };
      }
      writeFileSync(join(opts.cwd, "a.txt"), "a");
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return run(JSON.stringify({ summary: "did it", assumptions: [] }));
    },
    gate: () => ({ ok: true, output: "ok", costUsd: 0, reason: "" }),
    deliver: () => "https://github.com/o/r/pull/7",
    merge: mergePr,
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: () => ({ id: "issue-5", title: "Issue 5", body: "# Issue 5", source: "github:5" }),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = Target.parse({ path: repo, base: "main", intake: "text", delivery: "pr", merge: true, sealed: { run: "node {files}", mutants: 0 }, notify: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, ...extra });
  const rec = start("t", target, "Add a thing", home, deps);
  rec.task.source = "github:5";
  const out = advance(rec, target, home, deps);
  const later = (minutes: number) => watchRound("t", target, home, deps, new Date(Date.now() + minutes * 60_000));
  return { out, target, home, deps, later, saved: () => loadTaskRecord("t", rec.runId, home) };
}

const ci = (...bs: Check["bucket"][]): Check[] => bs.map((bucket, i) => ({ name: ["build", "lint", "e2e", "unit"][i], bucket }));

test("config: allowNoChecks is false unless the Target sets it", () => {
  expect(Target.parse({ path: tmp() }).allowNoChecks).toBe(false);
  expect(Target.parse({ path: tmp(), allowNoChecks: true }).allowNoChecks).toBe(true);
});

test("control: passing checks merge, pinned to the delivered commit, after the PR is made ready", () => {
  gh.checks = ci("pass", "pass", "pass");
  const s = ship();
  expect(merged()).toHaveLength(1);
  expect(merged()[0]).toEqual(expect.arrayContaining(["https://github.com/o/r/pull/7", "--match-head-commit", s.out.head!]));
  expect(gh.calls.findIndex((a) => a[1] === "ready")).toBeLessThan(gh.calls.findIndex((a) => a[1] === "merge"));
  expect(s.out).toMatchObject({ state: "done", merged: true });
  expect(s.out.mergeError).toBeUndefined();
});

test("failing checks leave the PR open, with the failing check named on the Task record", () => {
  gh.checks = ci("pass", "fail", "pass"); // one failure among passes must not be outvoted
  const s = ship();
  expect(merged()).toEqual([]);
  expect(s.out.state).toBe("done");
  expect(s.out.merged).toBeUndefined();
  expect(s.saved().mergeError).toContain("lint");
  expect(s.saved().mergeError).toMatch(/fail/i);
  // and it is not retried later
  gh.checks = ci("pass", "pass", "pass");
  s.later(5);
  expect(merged()).toEqual([]);
});

test("pending checks: nothing merges yet, the Task is done at once, and the next watch round merges once they pass", () => {
  gh.checks = ci("pass", "pending", "pass");
  const s = ship();
  expect(merged()).toEqual([]);
  expect(s.out).toMatchObject({ state: "done" });
  expect(s.out.merged).toBeUndefined();
  expect(s.later(10).idle).toBe(false); // still pending: --until-idle must not stop
  expect(merged()).toEqual([]);
  gh.checks = ci("pass", "pass", "pass");
  s.later(20);
  expect(merged()).toHaveLength(1);
  expect(merged()[0]).toEqual(expect.arrayContaining(["--match-head-commit", s.out.head!]));
  expect(s.saved()).toMatchObject({ state: "done", merged: true });
});

test("pending checks that turn failing are not merged", () => {
  gh.checks = ci("pending", "pass");
  const s = ship();
  gh.checks = ci("fail", "pass");
  s.later(10);
  expect(merged()).toEqual([]);
  expect(s.saved().mergeError).toContain("build");
  expect(s.saved().merged).toBeUndefined();
});

test("pending checks past 60 minutes leave the PR open with the reason; before that they are still waited for", () => {
  gh.checks = ci("pass", "pass", "pending");
  const s = ship();
  s.later(59);
  expect(merged()).toEqual([]);
  expect(s.saved().mergeError).toBeUndefined();
  s.later(61);
  expect(merged()).toEqual([]);
  expect(s.saved().merged).toBeUndefined();
  expect(s.saved().mergeError).toMatch(/time|wait|pending/i);
  expect(s.saved().mergeError).toContain("e2e");
  gh.checks = ci("pass", "pass", "pass"); // too late: the PR stays open
  s.later(90);
  expect(merged()).toEqual([]);
});

test("no checks reported: not merged by default, with the reason recorded", () => {
  gh.checks = "none";
  const s = ship();
  expect(merged()).toEqual([]);
  expect(s.out.state).toBe("done");
  expect(s.out.merged).toBeUndefined();
});

test("no checks reported: merged when the Target allows a repo without CI", () => {
  gh.checks = "none";
  const s = ship({ allowNoChecks: true });
  expect(merged()).toHaveLength(1);
  expect(s.out).toMatchObject({ state: "done", merged: true });
});

test("allowNoChecks does not excuse checks that did report a failure", () => {
  gh.checks = ci("fail");
  ship({ allowNoChecks: true });
  expect(merged()).toEqual([]);
});

test("checks that cannot be read never merge, even when the Target allows no checks", () => {
  gh.checks = "unreadable";
  const s = ship({ allowNoChecks: true });
  expect(merged()).toEqual([]);
  expect(s.out.merged).toBeUndefined();
});
