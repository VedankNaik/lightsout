// Acceptance tests: an optional per-Target command (`afterMerge` in the Target file) runs once after lightsout merges a PR.
// Covers: the field is read from the Target file; the command runs once after a merge with the merge commit and the PR link
// somewhere in its environment; it does not run when nothing was merged; a failure is recorded on the Task record and pinged
// (a ping beyond the ones a clean run sends); a failure pauses `pickup` for that Target until `resume-pickup`; a passing command
// pauses nothing and pings nothing extra.
// NOT covered: the names of the environment variables, the exact field that holds the result on the record or the wording of the
// ping, a timeout for the command, Azure PRs, the "settled later by watch" merge path, any revert (lightsout does none), and
// reading the command from anywhere but the Target file. The merge commit is taken to be the tip of the base after the merge
// (the test's merge double makes that commit); the result is looked for as text in the saved record file.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, expect, test } from "vitest";
import type { Target } from "./config.ts";
import { loadTarget } from "./config.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { flushPings, advance, start, watchRound, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const PR = "https://github.com/acme/widgets/pull/41";
const BOOM = "BOOM-MARKER-7731";
const ok = (text: string) => ({ ok: true, reason: "", costUsd: 0.1, sessionId: "s1", text, stdout: "{}", stderr: "" });

type Opts = { afterMerge?: string; merge?: boolean; mergeThrows?: boolean; pickup?: boolean; home?: string };

function make(o: Opts) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = o.home ?? tmp();
  const pings: { state: string; text: string }[] = [];
  const merges: string[] = [];
  const deps: Deps = {
    agent: (a) => {
      if (a.prompt.includes("acceptance tests")) {
        writeFileSync(join(a.cwd, "x.test.js"), `require("fs").existsSync("src/feature.txt") || process.exit(1)`);
        return ok(JSON.stringify({ files: ["x.test.js"] }));
      }
      mkdirSync(join(a.cwd, "src"), { recursive: true });
      writeFileSync(join(a.cwd, "src", `feature-${Math.random().toString(36).slice(2)}.txt`), "feature\n");
      writeFileSync(join(a.cwd, "src/feature.txt"), "feature\n");
      git(a.cwd, ["add", "-A"]);
      git(a.cwd, ["commit", "-q", "-m", "work"]);
      return ok(JSON.stringify({ summary: "did it", assumptions: [] }));
    },
    gate: () => ({ ok: true, output: "all green", costUsd: 0, reason: "" }),
    deliver: () => PR,
    merge: (_r, url) => {
      if (o.mergeThrows) throw new Error("merge refused");
      merges.push(url);
      git(repo, ["commit", "-q", "--allow-empty", "-m", "Merge pull request #41"]); // the merge commit lands on the base
    },
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async (_ch, state, text) => { pings.push({ state: String(state), text }); return []; },
    load: (intake, ref, cwd) => (intake === "github" ? { id: `github:${ref}`, title: `Issue ${ref}`, body: "do it", source: `github:${ref}` } : loadTask(intake, ref, cwd)),
    issues: () => (o.pickup ? [{ number: 9, title: "next", body: "" }] : []),
    issueState: () => "CLOSED",
  } as unknown as Deps;
  const target = {
    path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: o.merge ?? true, hold: [],
    sealed: { run: "node {files}" }, notify: [{ kind: "toast", on: ["waiting", "done", "stopped"] }], ask: { timeoutHours: 8 }, setup: [], gate: [],
    model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 },
    ...(o.pickup ? { pickup: "label:ready-for-agent" } : {}),
    ...(o.afterMerge ? { afterMerge: o.afterMerge } : {}),
  } as unknown as Target;
  return { repo, home, pings, merges, deps, target };
}

const fwd = (p: string) => p.replaceAll("\\", "/");
const dumpEnv = (file: string) => `node -e "require('fs').appendFileSync('${fwd(file)}',JSON.stringify(process.env)+'\\n')"`;
const failing = (file: string) => `node -e "require('fs').appendFileSync('${fwd(file)}','x\\n');console.error('${BOOM}');process.exit(3)"`;
const recordText = (home: string) => {
  const dir = join(home, "tasks", "t");
  return readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
};
const runTask = (m: ReturnType<typeof make>) => advance(start("t", m.target, "Add a feature", m.home, m.deps), m.target, m.home, m.deps);

test("the afterMerge command is read from the Target file", () => {
  const dir = tmp();
  const file = join(dir, "t.json");
  writeFileSync(file, JSON.stringify({ path: dir, gate: ["true"], afterMerge: "node smoke.js" }));
  expect((loadTarget(file) as unknown as { afterMerge?: string }).afterMerge).toBe("node smoke.js");
  writeFileSync(file, JSON.stringify({ path: dir, gate: ["true"] }));
  expect((loadTarget(file) as unknown as { afterMerge?: string }).afterMerge).toBeUndefined();
});

test("control: a Task with no afterMerge merges and ends done, with no extra ping and nothing recorded", () => {
  const m = make({});
  const out = runTask(m);
  expect(out.state).toBe("done");
  expect(out.merged).toBe(true);
  expect(m.merges).toEqual([PR]);
  expect(recordText(m.home)).not.toContain(BOOM);
});

test("the command runs once after the merge, with the merge commit and the PR link in its environment", () => {
  const out = join(tmp(), "env.log");
  const m = make({ afterMerge: dumpEnv(out) });
  const rec = runTask(m);
  expect(rec.state).toBe("done");
  expect(rec.merged).toBe(true);
  expect(existsSync(out)).toBe(true);
  const runs = readFileSync(out, "utf8").trim().split("\n");
  expect(runs).toHaveLength(1);
  const values = Object.values(JSON.parse(runs[0]) as Record<string, string>);
  const mergeCommit = git(m.repo, ["rev-parse", "main"]).trim();
  expect(mergeCommit).toMatch(/^[0-9a-f]{40}$/);
  expect(values).toContain(mergeCommit);
  expect(values).toContain(PR);
});

test("a passing command is not a failure: no extra ping, nothing recorded as failed, pickup not paused", async () => {
  const clean = make({});
  runTask(clean);
  await flushPings();
  const out = join(tmp(), "env.log");
  const m = make({ afterMerge: dumpEnv(out), pickup: true });
  const rec = runTask(m);
  await flushPings();
  expect(rec.state).toBe("done");
  expect(m.pings.length).toBe(clean.pings.length);
  const round = watchRound("t", m.target, m.home, m.deps);
  expect(round.started).toHaveLength(1);
});

test("nothing merged, nothing run: a refused merge and a Target without merge leave the command alone", () => {
  const a = join(tmp(), "a.log");
  const refused = make({ afterMerge: failing(a), mergeThrows: true });
  const r1 = runTask(refused);
  expect(r1.merged).toBeFalsy();
  const b = join(tmp(), "b.log");
  const off = make({ afterMerge: failing(b), merge: false });
  const r2 = runTask(off);
  expect(r2.merged).toBeFalsy();
  expect(existsSync(a)).toBe(false);
  expect(existsSync(b)).toBe(false);
});

test("a failing command is recorded on the Task with its output, and pinged", async () => {
  const clean = make({});
  runTask(clean);
  await flushPings();
  const out = join(tmp(), "runs.log");
  const m = make({ afterMerge: failing(out) });
  const rec = runTask(m);
  await flushPings();
  expect(readFileSync(out, "utf8").trim().split("\n")).toHaveLength(1); // ran once, not retried
  expect(rec.merged).toBe(true); // the merge stands; nothing is reverted
  expect(m.merges).toEqual([PR]);
  expect(recordText(m.home)).toContain(BOOM);
  expect(m.pings.length).toBeGreaterThan(clean.pings.length);
});

test("a failure pauses pickup for that Target; a clean Target next to it still picks up", async () => {
  const bad = make({ afterMerge: failing(join(tmp(), "r.log")), pickup: true });
  runTask(bad);
  const paused = watchRound("t", bad.target, bad.home, bad.deps);
  expect(paused.started).toEqual([]);
  expect(watchRound("t", bad.target, bad.home, bad.deps).started).toEqual([]); // still paused on the next round
  const fine = make({ pickup: true });
  runTask(fine);
  expect(watchRound("t", fine.target, fine.home, fine.deps).started).toHaveLength(1);
});

test("`lightsout resume-pickup <target>` lifts the pause", () => {
  const home = tmp();
  const bad = make({ afterMerge: failing(join(tmp(), "r.log")), pickup: true, home: join(home, ".lightsout") });
  runTask(bad);
  expect(watchRound("t", bad.target, bad.home, bad.deps).started).toEqual([]);
  const cli = join(dirname(fileURLToPath(import.meta.url)), "cli.ts");
  const r = spawnSync(process.execPath, [cli, "resume-pickup", "t"], { encoding: "utf8", env: { ...process.env, HOME: home, USERPROFILE: home } });
  expect(r.status, r.stderr).toBe(0);
  expect(watchRound("t", bad.target, bad.home, bad.deps).started).toHaveLength(1);
});
