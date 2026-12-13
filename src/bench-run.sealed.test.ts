// Sealed acceptance tests for `pnpm lightsout bench <target> [--runs k] [--model <id>]` (ADR 0017, ticket after bench --init).
// They drive the real CLI (src/cli.ts) as a child process with HOME pointed at a temp folder, real git in temp repos
// and a suite file written by hand. The agent is a stub: a node preload redirects the `claude` spawn to a small script
// that writes good or bad code depending on a marker in the task text, and blocks any `gh` call (logging it).
// NOT covered: the exact JSON field names of the results file beyond the commit, model, config hash, runId, outcome
// and the cost value; the exact wording of the report beyond `#<id> <outcome> (was <outcome>|new)` and `k/n` counts;
// total cost and minutes figures; cap hits and private-check failures as `fail`; retry counts and timing of the
// automatic retry; the layout of folders under ~/.lightsout/bench/<target>/<timestamp>/; Azure/GitHub intake; `watch`
// never starting a bench; a missing suite file or unknown Target.
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, test } from "vitest";
import { git } from "./git.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const GIT_ENV = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

beforeAll(() => {
  Object.assign(process.env, GIT_ENV);
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const created: string[] = [];
afterAll(() => {
  for (const f of created.splice(0)) rmSync(f, { force: true });
});

const PRELOAD = `
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { appendFileSync } from "node:fs";
import { basename } from "node:path";
const stub = process.env.STUB_SCRIPT;
const orig = { spawn: cp.spawn, spawnSync: cp.spawnSync, execFileSync: cp.execFileSync, execSync: cp.execSync };
const isGh = (c) => /^gh(\\.exe)?$/i.test(basename(String(c))) || /^\\s*gh(\\.exe)?\\s/i.test(String(c));
const block = (c, a) => { appendFileSync(process.env.GH_LOG, JSON.stringify([String(c), ...(Array.isArray(a) ? a : [])]) + "\\n"); throw new Error("gh is blocked in this test"); };
cp.spawn = (c, a, ...r) => (c === "claude" ? orig.spawn(process.execPath, [stub, ...(a || [])], ...r) : isGh(c) ? block(c, a) : orig.spawn(c, a, ...r));
cp.spawnSync = (c, a, ...r) => (isGh(c) ? block(c, a) : orig.spawnSync(c, a, ...r));
cp.execFileSync = (c, a, ...r) => (isGh(c) ? block(c, a) : orig.execFileSync(c, a, ...r));
cp.execSync = (c, ...r) => (isGh(c) ? block(c, []) : orig.execSync(c, ...r));
syncBuiltinESMExports();
`;

// Markers in the task text steer the stub: PASSME writes code the sealed tests accept, NOPE code they reject,
// LIMITME answers with a usage-limit error, ASKME asks a question first, FLAKY passes on every other call.
const STUB = `
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
const args = process.argv.slice(2);
const prompt = readFileSync(0, "utf8");
const cwd = process.cwd();
const git = (...a) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();
const plan = args.includes("plan");
const resume = args.includes("--resume");
let commits = [];
let common = "";
try { commits = git("log", "--all", "--format=%H").split(/\\s+/).filter(Boolean); common = resolve(cwd, git("rev-parse", "--git-common-dir")); } catch {}
appendFileSync(process.env.STUB_LOG, JSON.stringify({ cwd, args, plan, resume, commits, common, prompt: prompt.slice(0, 3000) }) + "\\n");
const out = (o) => { process.stdout.write(JSON.stringify({ type: "result", is_error: false, session_id: "sess-1", total_cost_usd: 0.25, ...o })); process.exit(0); };
if (plan) out({ result: "1. do the thing" });
if (prompt.includes("LIMITME")) out({ is_error: true, result: "You've hit your 5-hour limit, resets 3am" });
if (prompt.includes("ASKME") && !resume && !prompt.includes("Which color?")) out({ structured_output: { summary: "need input", assumptions: [], question: "Which color?" } });
let good = prompt.includes("PASSME") || resume || process.env.STUB_ALL_PASS === "1";
if (prompt.includes("FLAKY")) {
  const f = process.env.STUB_STATE;
  const n = existsSync(f) ? Number(readFileSync(f, "utf8")) : 0;
  writeFileSync(f, String(n + 1));
  good = n % 2 === 0;
}
writeFileSync(join(cwd, "impl.mjs"), "export const f = (x) => x " + (good ? "*" : "+") + " 2;\\n");
git("add", "-A");
git("commit", "-q", "-m", "work");
out({ structured_output: { summary: "did it", assumptions: [] } });
`;

const assets = tmp();
writeFileSync(join(assets, "preload.mjs"), PRELOAD);
writeFileSync(join(assets, "stub-claude.mjs"), STUB);

const SEALED_PATH = "check.sealed.mjs";
const SEALED = 'import { f } from "./impl.mjs";\nif (f(3) !== 6) throw new Error("f(3) should be 6");\nif (f(10) !== 20) throw new Error("f(10) should be 20");\n';

type T = { n: number; marker: string };

/** A Target repo with history: an early commit, the base the Tasks started from, then the merged fix. */
function world(tasks: T[]) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  writeFileSync(join(repo, "README.md"), "one\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "one"]);
  writeFileSync(join(repo, "README.md"), "two\n");
  git(repo, ["commit", "-q", "-a", "-m", "base"]);
  const baseSha = git(repo, ["rev-parse", "HEAD"]);
  writeFileSync(join(repo, "impl.mjs"), "export const f = (x) => x * 2;\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "the merged fix"]);
  const fixSha = git(repo, ["rev-parse", "HEAD"]);
  const remote = tmp();
  git(remote, ["init", "-q", "--bare", "-b", "main"]);
  git(repo, ["remote", "add", "origin", remote]);
  git(repo, ["push", "-q", "origin", "main"]);

  const target = `bench-${randomUUID().slice(0, 8)}`;
  const configFile = join(root, "targets", `${target}.json`);
  const suiteFile = join(root, "targets", `${target}.bench.json`);
  created.push(configFile, suiteFile);
  writeFileSync(
    configFile,
    JSON.stringify({
      path: repo,
      base: "main",
      delivery: "pr",
      planGate: true,
      merge: true,
      notify: [],
      model: "model-from-config",
      gate: ["node --version"],
      sealed: { run: "node {files}", mutants: 0 },
      caps: { maxTurns: 5, maxBudgetUsd: 10, wallMinutes: 5, repairRounds: 0 },
    }),
  );
  const home = tmp();
  const env = { HOME: home, USERPROFILE: home, STUB_LOG: join(assets, `${target}.stub.log`), GH_LOG: join(assets, `${target}.gh.log`), STUB_STATE: join(assets, `${target}.state`) };
  const entry = (t: T) => ({
    runId: `2026120100000${t.n}`,
    task: { id: String(t.n), title: `Task ${t.n}`, body: `Task ${t.n}: make f double its argument. ${t.marker}`, source: "github" },
    baseSha,
    sealed: [{ path: SEALED_PATH, sha256: sha(SEALED), content: SEALED }],
  });
  const writeSuite = (ts: T[]) => writeFileSync(suiteFile, JSON.stringify(ts.map(entry), null, 2));
  writeSuite(tasks);
  return { repo, remote, baseSha, fixSha, target, configFile, home, env, writeSuite, bench: (args: string[], extra: Record<string, string> = {}) => runBench(target, args, { ...env, ...extra }) };
}

function runBench(target: string, args: string[], env: Record<string, string>) {
  const r = spawnSync(process.execPath, ["src/cli.ts", "bench", target, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 100_000,
    env: { ...process.env, ...GIT_ENV, ...env, STUB_SCRIPT: join(assets, "stub-claude.mjs"), NODE_OPTIONS: `--import=${pathToFileURL(join(assets, "preload.mjs")).href}` },
  });
  return { stdout: r.stdout ?? "", stderr: r.stderr ?? "", status: r.status, all: `${r.stdout}\n${r.stderr}` };
}

const lineFor = (stdout: string, id: number) => stdout.split(/\r?\n/).find((l) => new RegExp(`#${id}(?!\\d)`).test(l)) ?? "";
const stubCalls = (w: { env: { STUB_LOG: string } }): any[] => (existsSync(w.env.STUB_LOG) ? readFileSync(w.env.STUB_LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const resultFiles = (w: { home: string; target: string }) => {
  const dir = join(w.home, ".lightsout", "bench", w.target);
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => join(dir, f)) : [];
};
/** Every object in a JSON value that has a `runId`: the per-replay entries, wherever the file nests them. */
function replaysIn(v: unknown, found: any[] = []): any[] {
  if (Array.isArray(v)) v.forEach((x) => replaysIn(x, found));
  else if (v && typeof v === "object") {
    if ("runId" in v) found.push(v);
    else Object.values(v).forEach((x) => replaysIn(x, found));
  }
  return found;
}
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)]));
}
const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Scenario 1+2: a suite of one passing and one failing Task, benched twice; the second time a Task is added
// and the stub passes everything.
const twice = (() => {
  let memo: ReturnType<typeof compute> | undefined;
  function compute() {
    const w = world([{ n: 93, marker: "PASSME" }, { n: 94, marker: "NOPE" }]);
    const before = { branches: git(w.repo, ["branch", "--format=%(refname:short)"]), remote: git(w.repo, ["ls-remote", w.remote]), head: git(w.repo, ["rev-parse", "HEAD"]) };
    const first = w.bench([]);
    const callsAfterFirst = stubCalls(w);
    const firstFiles = resultFiles(w);
    sleep(1300);
    w.writeSuite([{ n: 93, marker: "PASSME" }, { n: 94, marker: "NOPE" }, { n: 95, marker: "PASSME" }]);
    const second = w.bench([], { STUB_ALL_PASS: "1" });
    return { w, before, first, callsAfterFirst, firstFiles, second };
  }
  return () => (memo ??= compute());
})();

test("a pass and a fail print one line each, a 1/2 pass rate, and the exit is clean", () => {
  const { first } = twice();
  expect(first.status, first.all).toBe(0);
  expect(lineFor(first.stdout, 93)).toMatch(/pass/);
  expect(lineFor(first.stdout, 93)).not.toMatch(/fail|error/);
  expect(lineFor(first.stdout, 94)).toMatch(/fail/);
  expect(lineFor(first.stdout, 94)).not.toMatch(/pass/);
  expect(first.stdout).toMatch(/1\/2/);
  // The worst wrong answer: counting the failing Task as a pass.
  expect(first.stdout).not.toMatch(/2\/2/);
});

test("the results file is stamped with the lightsout commit, the model and the sha256 of the Target config", () => {
  const { w, first } = twice();
  expect(first.status, first.all).toBe(0);
  const files = twice().firstFiles;
  expect(files).toHaveLength(1);
  const text = readFileSync(files[0], "utf8");
  expect(text).toContain(git(root, ["rev-parse", "HEAD"]));
  expect(text).toContain("model-from-config");
  expect(text).toContain(sha(readFileSync(w.configFile)));
  const replays = replaysIn(JSON.parse(text));
  expect(replays).toHaveLength(2);
  expect(replays.map((r) => r.outcome).sort()).toEqual(["fail", "pass"]);
  // The passing replay's one agent call cost $0.25.
  expect(JSON.stringify(replays.find((r) => r.outcome === "pass"))).toContain("0.25");
});

test("the Target repo gets no new branches, worktrees or pushes, no gh call is made, and no Task records appear", () => {
  const { w, before, first } = twice();
  expect(first.status, first.all).toBe(0);
  expect(git(w.repo, ["branch", "--format=%(refname:short)"])).toBe(before.branches);
  expect(git(w.repo, ["worktree", "list", "--porcelain"]).split("\n").filter((l) => l.startsWith("worktree "))).toHaveLength(1);
  expect(git(w.repo, ["ls-remote", w.remote])).toBe(before.remote);
  expect(git(w.repo, ["rev-parse", "HEAD"])).toBe(before.head);
  expect(existsSync(w.env.GH_LOG) ? readFileSync(w.env.GH_LOG, "utf8") : "").toBe("");
  expect(existsSync(join(w.home, ".lightsout", "tasks", w.target))).toBe(false);
});

test("each replay runs in a standalone clone holding only the base commit, removed afterwards; the run logs stay under bench/", () => {
  const { w, first, callsAfterFirst } = twice();
  expect(first.status, first.all).toBe(0);
  expect(callsAfterFirst.length).toBeGreaterThanOrEqual(2);
  for (const c of callsAfterFirst) {
    expect(c.plan).toBe(false); // the plan gate is off although the Target turns it on
    expect(resolve(c.cwd)).not.toBe(resolve(w.repo));
    // `git log --all` in the clone: the base commit and its fetched ancestors, never the merged fix.
    expect(c.commits).toContain(w.baseSha);
    expect(c.commits).not.toContain(w.fixSha);
    // Its own .git, not the Target's shared one.
    expect(resolve(c.common).toLowerCase().startsWith(resolve(c.cwd).toLowerCase())).toBe(true);
    expect(existsSync(c.cwd)).toBe(false);
  }
  const benchDir = join(w.home, ".lightsout", "bench", w.target);
  const files = filesUnder(benchDir).map((f) => basename(f));
  expect(files).toContain("gate.log");
  expect(files).toContain(SEALED_PATH);
});

test("a second bench compares each Task with the first: (was pass), (was fail), and (new) for a Task added in between", () => {
  const { w, second } = twice();
  expect(second.status, second.all).toBe(0);
  expect(resultFiles(w)).toHaveLength(2);
  expect(lineFor(second.stdout, 93)).toMatch(/pass \(was pass\)/);
  expect(lineFor(second.stdout, 94)).toMatch(/pass \(was fail\)/);
  expect(lineFor(second.stdout, 95)).toMatch(/pass \(new\)/);
  // The rate counts only Tasks both benches ran (#93 and #94): 2/2, not 3/3.
  expect(second.stdout).toMatch(/2\/2/);
  expect(second.stdout).not.toMatch(/3\/3/);
});

test("a replay stopped by a usage limit is an error and out of the pass rate; a question does not wait", () => {
  const w = world([{ n: 93, marker: "PASSME" }, { n: 96, marker: "LIMITME" }, { n: 98, marker: "ASKME PASSME" }]);
  const r = w.bench([]);
  expect(r.status, r.all).toBe(0);
  expect(lineFor(r.stdout, 96)).toMatch(/error/);
  expect(lineFor(r.stdout, 96)).not.toMatch(/pass/);
  expect(lineFor(r.stdout, 93)).toMatch(/pass/);
  // #98 asked "Which color?" with no default; it was answered as an Assumption and the build went on to a pass.
  expect(lineFor(r.stdout, 98)).toMatch(/pass/);
  expect(lineFor(r.stdout, 98)).not.toMatch(/waiting|error/);
  expect(stubCalls(w).filter((c) => c.prompt.includes("ASKME")).length).toBeGreaterThanOrEqual(1);
  expect(stubCalls(w).length).toBeGreaterThanOrEqual(4);
  // 2 passes of 2 counted Tasks; the error is not a failure.
  expect(r.stdout).toMatch(/2\/2/);
  expect(r.stdout).not.toMatch(/2\/3|1\/3/);
  const outcomes = replaysIn(JSON.parse(readFileSync(resultFiles(w)[0], "utf8"))).map((x) => x.outcome).sort();
  expect(outcomes).toEqual(["error", "pass", "pass"]);
  expect(existsSync(join(w.home, ".lightsout", "tasks", w.target))).toBe(false);
});

test("--runs 2 reports passes out of 2 per Task, and --model overrides the Target's model", () => {
  const w = world([{ n: 93, marker: "PASSME" }, { n: 97, marker: "FLAKY" }]);
  const r = w.bench(["--runs", "2", "--model", "model-override-7"]);
  expect(r.status, r.all).toBe(0);
  expect(lineFor(r.stdout, 93)).toMatch(/2\/2/);
  expect(lineFor(r.stdout, 97)).toMatch(/1\/2/);
  expect(lineFor(r.stdout, 97)).not.toMatch(/2\/2/);
  const calls = stubCalls(w);
  expect(calls).toHaveLength(4);
  for (const c of calls) expect(c.args[c.args.indexOf("--model") + 1]).toBe("model-override-7");
  const text = readFileSync(resultFiles(w)[0], "utf8");
  expect(text).toContain("model-override-7");
  expect(text).not.toContain("model-from-config");
  expect(replaysIn(JSON.parse(text))).toHaveLength(4);
});
