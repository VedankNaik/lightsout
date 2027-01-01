// Sealed acceptance tests for the per-Target lock: two lightsout commands must not work the same Target at once.
// They drive the real CLI (src/cli.ts) as child processes with HOME pointed at a temp folder, real git in temp repos,
// and a node preload that fakes `gh` and redirects the `claude` spawn to a stub. Markers in an issue body steer the
// stub: SLOWME holds the agent for 12 seconds before succeeding, HANGME holds it for 40 seconds and never finishes,
// FAILME fails with a plain error, anything else succeeds at once.
// NOT covered: where the lock lives or what it contains (only that the refusal names the holder's pid); a lock held by
// another host; two commands racing in the same microsecond; `run` and `resume` (only `watch` and `retry` are driven as
// the second command); locks of different Targets not blocking each other; the lock being freed by a clean exit
// after a long `watch` loop; and the scheduled-task command line.
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, test } from "vitest";
import { git } from "./git.ts";
import { listTasks } from "./task.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const GIT_ENV = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
beforeAll(() => {
  Object.assign(process.env, GIT_ENV);
});
const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const created: string[] = [];
afterAll(() => {
  for (const f of created.splice(0)) rmSync(f, { force: true });
});

const PRELOAD = `
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
const stub = process.env.STUB_SCRIPT;
const orig = { spawn: cp.spawn, execFileSync: cp.execFileSync };
const isGh = (c) => /^gh(\\.exe)?$/i.test(basename(String(c)));
const issues = () => JSON.parse(readFileSync(process.env.GH_ISSUES, "utf8"));
const gh = (a) => {
  if (a[0] === "issue" && a[1] === "list") return JSON.stringify(issues().map(({ number, title, body }) => ({ number, title, body })));
  if (a[0] === "issue" && a[1] === "view") {
    if (a.includes("state")) return JSON.stringify({ state: "CLOSED" });
    const i = issues().find((x) => String(x.number) === a[2]);
    if (!i) throw new Error("no such issue " + a[2]);
    return JSON.stringify({ ...i, url: "https://github.com/o/r/issues/" + i.number });
  }
  if (a[0] === "api") {
    const path = a.join(" ");
    if (path.includes("dependencies")) return "[[]]";
    if (a.includes("-f")) return JSON.stringify({ id: 7 });
    return JSON.stringify([[]]);
  }
  throw new Error("unexpected gh call: " + a.join(" "));
};
cp.spawn = (c, a, ...r) => (c === "claude" ? orig.spawn(process.execPath, [stub, ...(a || [])], ...r) : orig.spawn(c, a, ...r));
cp.execFileSync = (c, a, ...r) => (isGh(c) ? gh(a || []) : orig.execFileSync(c, a, ...r));
syncBuiltinESMExports();
`;

const STUB = `
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, join } from "node:path";
const args = process.argv.slice(2);
const prompt = readFileSync(0, "utf8");
const cwd = process.cwd();
const git = (...a) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();
const sleep = (s) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, s * 1000);
const out = (o) => { process.stdout.write(JSON.stringify({ type: "result", is_error: false, session_id: "sess-1", total_cost_usd: 0.1, ...o })); process.exit(0); };
if (prompt.includes("FAILME")) out({ is_error: true, result: "agent crashed: boom" });
if (prompt.includes("HANGME")) { sleep(40); process.exit(1); }
if (prompt.includes("SLOWME")) sleep(12);
writeFileSync(join(cwd, "work-" + basename(cwd) + ".txt"), "done\\n");
git("add", "-A");
git("commit", "-q", "-m", "work");
out({ structured_output: { summary: "did it", assumptions: [] } });
`;

const assets = tmp();
writeFileSync(join(assets, "preload.mjs"), PRELOAD);
writeFileSync(join(assets, "stub-claude.mjs"), STUB);

type Issue = { number: number; body: string };

function world(issues: Issue[]) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  writeFileSync(join(repo, "README.md"), "one\n");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "one"]);
  const remote = tmp();
  git(remote, ["init", "-q", "--bare", "-b", "main"]);
  git(repo, ["remote", "add", "origin", remote]);
  git(repo, ["push", "-q", "origin", "main"]);
  const target = `tlock-${randomUUID().slice(0, 8)}`;
  const file = join(root, "targets", `${target}.json`);
  created.push(file);
  mkdirSync(join(root, "targets"), { recursive: true });
  writeFileSync(file, JSON.stringify({ path: repo, base: "main", intake: "github", pickup: "label:ready-for-agent", delivery: "commit", notify: [], passEnv: ["NODE_OPTIONS", "STUB_SCRIPT"], gate: ["node --version"], caps: { maxTurns: 5, maxBudgetUsd: 10, wallMinutes: 5, repairRounds: 0 } }));
  const home = tmp();
  const ghIssues = join(assets, `${target}.issues.json`);
  writeFileSync(ghIssues, JSON.stringify(issues.map((i) => ({ number: i.number, title: `Issue ${i.number}`, body: i.body }))));
  const env = { ...process.env, ...GIT_ENV, HOME: home, USERPROFILE: home, GH_ISSUES: ghIssues, STUB_SCRIPT: join(assets, "stub-claude.mjs"), NODE_OPTIONS: `--import=${pathToFileURL(join(assets, "preload.mjs")).href}` };
  const tasks = () => listTasks(target, join(home, ".lightsout"));
  /** Start a command and return at once; `done` settles when it exits. */
  const launch = (args: string[]) => {
    const child = spawn(process.execPath, ["src/cli.ts", ...args], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const started = Date.now();
    const done = new Promise<{ status: number | null; out: string; ms: number }>((res) => child.on("close", (status) => res({ status, out, ms: Date.now() - started })));
    return { child, pid: child.pid!, done, output: () => out };
  };
  const watch = (...more: string[]) => launch(["watch", target, "--every", "0.02", "--once", ...more]);
  const sync = (args: string[]) => spawnSync(process.execPath, ["src/cli.ts", ...args], { cwd: root, env, encoding: "utf8", timeout: 60_000 });
  const midRun = () => tasks().some((t) => t.state !== "waiting" && t.state !== "done" && t.state !== "stopped");
  const waitFor = async (what: () => boolean, ms = 40_000) => {
    for (const t = Date.now(); Date.now() - t < ms; ) {
      if (what()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("timed out waiting for the first process to start its Task");
  };
  return { target, tasks, launch, watch, sync, midRun, waitFor, sources: () => tasks().map((t) => t.task.source).sort() };
}

const plain = (...ns: number[]): Issue[] => ns.map((number) => ({ number, body: `Do thing ${number}.` }));

test("control: a lone round with no other process starts the issue and finishes it", async () => {
  const w = world(plain(1));
  const r = await w.watch().done;
  expect(r.status, r.out).toBe(0);
  expect(w.sources()).toEqual(["github:1"]);
  expect(w.tasks()[0].state).toBe("done");
});

test("two rounds started together: the issue starts once, one round runs and the other is refused", async () => {
  const w = world([{ number: 5, body: "SLOWME" }]);
  const a = w.watch();
  const b = w.watch();
  const [ra, rb] = await Promise.all([a.done, b.done]);
  // exactly one process worked the Target; the other failed
  expect([ra.status, rb.status].filter((s) => s === 0), `${ra.out}\n---\n${rb.out}`).toHaveLength(1);
  expect([ra.status, rb.status].filter((s) => s !== 0 && s !== null), `${ra.out}\n---\n${rb.out}`).toHaveLength(1);
  expect(w.sources()).toEqual(["github:5"]);
  expect(w.tasks()[0].state).toBe("done");
}, 90_000);

test("a second command fails at once, names the process that holds the lock, and does not wait", async () => {
  const w = world([{ number: 7, body: "HANGME" }]);
  const a = w.watch();
  try {
    await w.waitFor(w.midRun);
    const b = w.watch();
    const rb = await b.done;
    expect(rb.status, rb.out).not.toBe(0);
    expect(rb.status, rb.out).not.toBeNull();
    expect(rb.out, "the refusal names the holder's pid").toMatch(new RegExp(`(?<!\\d)${a.pid}(?!\\d)`));
    expect(rb.out).toMatch(/lock|held|holds|already/i);
    expect(rb.ms, "it must not wait for the holder").toBeLessThan(10_000);
    expect(w.sources(), "the refused command started nothing").toEqual(["github:7"]);
  } finally {
    a.child.kill("SIGKILL");
    await a.done;
  }
}, 90_000);

test("a retry started by hand is refused while a round holds the Target, and the stopped Task is left as it was", async () => {
  const w = world([{ number: 21, body: "FAILME" }, { number: 22, body: "HANGME" }]);
  const a = w.watch();
  try {
    await w.waitFor(() => w.tasks().some((t) => t.task.source === "github:22") && w.midRun());
    const failed = w.tasks().find((t) => t.task.source === "github:21")!;
    expect(failed.state).toBe("stopped");
    const historyBefore = failed.history.length;
    const r = w.sync(["retry", w.target, failed.runId]);
    expect(r.status, `${r.stdout}\n${r.stderr}`).not.toBe(0);
    expect(`${r.stdout}\n${r.stderr}`).toMatch(new RegExp(`(?<!\\d)${a.pid}(?!\\d)`));
    expect(w.tasks().find((t) => t.runId === failed.runId)!.history).toHaveLength(historyBefore);
  } finally {
    a.child.kill("SIGKILL");
    await a.done;
  }
}, 90_000);

test("worst wrong answer: a lock left by a dead process blocks nothing, and the next round starts the next issue", async () => {
  const w = world([{ number: 31, body: "HANGME" }, ...plain(32)]);
  const a = w.watch();
  await w.waitFor(w.midRun);
  // While the holder lives the Target is locked: this is what proves a lock exists to be left behind.
  const during = await w.watch().done;
  expect(during.status, during.out).not.toBe(0);
  expect(during.out).toMatch(new RegExp(`(?<!\\d)${a.pid}(?!\\d)`));
  // The holder dies without a chance to clean up.
  a.child.kill("SIGKILL");
  await a.done;
  const next = await w.watch().done;
  expect(next.status, next.out).toBe(0);
  expect(w.sources()).toEqual(["github:31", "github:32"]);
  const byIssue = (n: number) => w.tasks().find((t) => t.task.source === `github:${n}`)!.state;
  expect(byIssue(31)).toBe("stopped");
  expect(byIssue(32)).toBe("done");
}, 120_000);
