// Sealed acceptance tests for `pnpm lightsout watch <target> --max <n>`.
// They drive the real CLI (src/cli.ts) as a child process with HOME pointed at a temp folder, real git in temp repos,
// and a node preload that fakes `gh` (issue list/view, comments, status posts) and redirects the `claude` spawn to a stub.
// Markers in an issue body steer the stub: ASKME asks a high-risk question until the reply text BLUE-ANSWER shows up,
// LIMITME fails with a usage-limit error, FAILME fails with a plain error (no automatic retry), anything else succeeds.
// NOT covered: the exact wording of the exit summary beyond a line holding `#<issue>` and the Task's end state word
// (done / waiting / stopped); the real 60-minute and 10-minute retry waits (a limit stop is only shown to keep `watch`
// alive); a network-error retry; a low-risk question timing out; a plan gate wait; Azure/text/file intake; the spending
// limit (#148); `watch` with `--until-idle`; and the scheduled-task command line.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
import { readFileSync, existsSync } from "node:fs";
import { basename } from "node:path";
const stub = process.env.STUB_SCRIPT;
const orig = { spawn: cp.spawn, spawnSync: cp.spawnSync, execFileSync: cp.execFileSync, execSync: cp.execSync };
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
    const m = /issues\\/(\\d+)\\/comments/.exec(path);
    const f = process.env.GH_COMMENTS;
    const all = f && existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
    return JSON.stringify([(all[m?.[1] ?? ""] ?? []).map((body) => ({ body }))]);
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
const out = (o) => { process.stdout.write(JSON.stringify({ type: "result", is_error: false, session_id: "sess-1", total_cost_usd: 0.1, ...o })); process.exit(0); };
if (args.includes("plan")) out({ result: "1. do the thing" });
if (prompt.includes("LIMITME")) out({ is_error: true, result: "You've hit your 5-hour limit, resets 3am" });
if (prompt.includes("FAILME")) out({ is_error: true, result: "agent crashed: boom" });
if (prompt.includes("ASKME") && !prompt.includes("BLUE-ANSWER")) out({ structured_output: { summary: "need input", assumptions: [], question: "Which color?" } });
writeFileSync(join(cwd, "work-" + basename(cwd) + ".txt"), "done\\n");
git("add", "-A");
git("commit", "-q", "-m", "work");
out({ structured_output: { summary: "did it", assumptions: [] } });
`;

const assets = tmp();
writeFileSync(join(assets, "preload.mjs"), PRELOAD);
writeFileSync(join(assets, "stub-claude.mjs"), STUB);

type Issue = { number: number; body: string };
const QUESTION = "lightsout has a question:\n\nWhich color?\n\nRisk: high\n\n<!-- lightsout -->";

/** A Target repo with a bare remote, a Target file with `pickup`, a fresh HOME, and open issues in the fake GitHub. */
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
  const target = `wmax-${randomUUID().slice(0, 8)}`;
  const file = join(root, "targets", `${target}.json`);
  created.push(file);
  mkdirSync(join(root, "targets"), { recursive: true });
  writeFileSync(file, JSON.stringify({ path: repo, base: "main", intake: "github", pickup: "label:ready-for-agent", delivery: "commit", notify: [], passEnv: ["NODE_OPTIONS", "STUB_SCRIPT"], gate: ["node --version"], caps: { maxTurns: 5, maxBudgetUsd: 10, wallMinutes: 5, repairRounds: 0 } }));
  const home = tmp();
  const ghIssues = join(assets, `${target}.issues.json`);
  const ghComments = join(assets, `${target}.comments.json`);
  const setIssues = (is: Issue[]) => writeFileSync(ghIssues, JSON.stringify(is.map((i) => ({ number: i.number, title: `Issue ${i.number}`, body: i.body }))));
  setIssues(issues);
  const env = { HOME: home, USERPROFILE: home, GH_ISSUES: ghIssues, GH_COMMENTS: ghComments };
  const run = (args: string[], timeout = 90_000) => {
    const r = spawnSync(process.execPath, ["src/cli.ts", "watch", target, "--every", "0.02", ...args], {
      cwd: root,
      encoding: "utf8",
      timeout,
      env: { ...process.env, ...GIT_ENV, ...env, STUB_SCRIPT: join(assets, "stub-claude.mjs"), NODE_OPTIONS: `--import=${pathToFileURL(join(assets, "preload.mjs")).href}` },
    });
    // spawnSync kills a child that outlives `timeout`: status is then null. A watch that exited by itself has a status.
    return { stdout: r.stdout ?? "", stderr: r.stderr ?? "", status: r.status, stillRunning: r.status === null, all: `${r.stdout}\n${r.stderr}` };
  };
  const tasks = () => listTasks(target, join(home, ".lightsout"));
  const sources = () => tasks().map((t) => t.task.source).sort();
  const stateOf = (n: number) => tasks().find((t) => t.task.source === `github:${n}`)?.state;
  return { target, home, run, tasks, sources, stateOf, setIssues, comments: (o: Record<string, string[]>) => writeFileSync(ghComments, JSON.stringify(o)) };
}

const plain = (...ns: number[]): Issue[] => ns.map((number) => ({ number, body: `Do thing ${number}.` }));
const lineFor = (stdout: string, n: number) => stdout.split(/\r?\n/).filter((l) => new RegExp(`#${n}(?!\\d)`).test(l)).join("\n");

test("control: without --max, one round starts every matching issue", () => {
  const w = world(plain(11, 12, 13));
  const r = w.run(["--once"]);
  expect(r.status, r.all).toBe(0);
  expect(w.sources()).toEqual(["github:11", "github:12", "github:13"]);
  expect(w.tasks().map((t) => t.state)).toEqual(["done", "done", "done"]);
});

test("--max 2 with four matching issues starts only the two oldest, then watch exits by itself", () => {
  // The fake GitHub lists them newest first; pickup must still go by issue number, oldest first.
  const w = world(plain(24, 23, 22, 21));
  const r = w.run(["--max", "2"]);
  expect(r.stillRunning, "watch should have exited after the two Tasks finished").toBe(false);
  expect(r.status, r.all).toBe(0);
  expect(w.sources()).toEqual(["github:21", "github:22"]);
  expect(w.stateOf(21)).toBe("done");
  expect(w.stateOf(22)).toBe("done");
});

test("on exit it prints each Task it started and how it ended, and nothing for issues it never started", () => {
  const w = world(plain(31, 32, 33));
  const r = w.run(["--max", "2"]);
  expect(r.status, r.all).toBe(0);
  expect(lineFor(r.stdout, 31)).toMatch(/done/);
  expect(lineFor(r.stdout, 32)).toMatch(/done/);
  expect(r.stdout).not.toMatch(/#33(?!\d)/);
});

test("with --once, the single round starts at most n and exits", () => {
  const w = world(plain(41, 42, 43, 44, 45));
  const r = w.run(["--once", "--max", "3"]);
  expect(r.status, r.all).toBe(0);
  expect(w.sources()).toEqual(["github:41", "github:42", "github:43"]);
});

test("--max larger than the matches is no limit: all are started and watch still exits once they are done", () => {
  const w = world(plain(51, 52));
  const r = w.run(["--max", "5"]);
  expect(r.stillRunning, "watch should exit once both Tasks are done").toBe(false);
  expect(r.status, r.all).toBe(0);
  expect(w.sources()).toEqual(["github:51", "github:52"]);
});

test("a Task that stopped with no retry to come ends watch, and it still counted toward n", () => {
  const w = world([{ number: 61, body: "FAILME" }, ...plain(62, 63)]);
  const r = w.run(["--max", "2"]);
  expect(r.stillRunning, "a plain failure has no automatic retry, watch should exit").toBe(false);
  expect(r.status, r.all).toBe(0);
  expect(w.sources()).toEqual(["github:61", "github:62"]);
  expect(w.stateOf(61)).toBe("stopped");
  expect(w.stateOf(62)).toBe("done");
  expect(lineFor(r.stdout, 61)).toMatch(/stopped/);
  expect(lineFor(r.stdout, 62)).toMatch(/done/);
});

test("a Task waiting on a question only a person can answer ends watch", () => {
  const w = world([{ number: 71, body: "ASKME" }, ...plain(72)]);
  const r = w.run(["--max", "1"]);
  expect(r.stillRunning, "a high-risk question waits for a person, watch should exit").toBe(false);
  expect(r.status, r.all).toBe(0);
  expect(w.sources()).toEqual(["github:71"]);
  expect(w.stateOf(71)).toBe("waiting");
  expect(lineFor(r.stdout, 71)).toMatch(/waiting/);
});

test("worst wrong answer: watch must not exit while a started Task waits out a usage-limit retry, and must not pick up more", () => {
  const w = world([{ number: 81, body: "LIMITME" }, ...plain(82, 83)]);
  // The retry is due 60 minutes after the stop, so within the window the Task stays stopped and watch has to stay alive.
  const r = w.run(["--max", "1"], 15_000);
  expect(w.stateOf(81)).toBe("stopped");
  expect(w.sources()).toEqual(["github:81"]);
  expect(r.stillRunning, `watch exited with status ${r.status} while a retry was still to come:\n${r.all}`).toBe(true);
});

test("resumed Tasks don't count: a reply resumes the waiting Task, and pickup still starts n new ones", () => {
  const w = world([{ number: 91, body: "ASKME" }, ...plain(92, 93, 94)]);
  const first = w.run(["--once", "--max", "1"]);
  expect(first.status, first.all).toBe(0);
  expect(w.sources()).toEqual(["github:91"]);
  expect(w.stateOf(91)).toBe("waiting");
  // A person answers on the ticket; the next process resumes #91 and may start one new Task.
  w.comments({ "91": [QUESTION, "BLUE-ANSWER"] });
  const second = w.run(["--once", "--max", "1"]);
  expect(second.status, second.all).toBe(0);
  expect(w.stateOf(91)).toBe("done");
  expect(w.sources()).toEqual(["github:91", "github:92"]);
});

test("--max must be a positive whole number: 0, negative, fractional, text and a missing value are refused and start nothing", () => {
  for (const bad of [["--max", "0"], ["--max", "-1"], ["--max", "1.5"], ["--max", "abc"], ["--max"]]) {
    const w = world(plain(101, 102));
    const r = w.run(["--once", ...bad], 60_000);
    expect(r.status, `${bad.join(" ")}: ${r.all}`).toBe(2);
    expect(r.stderr, bad.join(" ")).toMatch(/--max/);
    expect(w.sources(), bad.join(" ")).toEqual([]);
  }
});

test("the usage text for watch lists --max, both on its own and in the full command list", () => {
  const own = spawnSync(process.execPath, ["src/cli.ts", "watch"], { cwd: root, encoding: "utf8", env: { ...process.env, HOME: tmp(), USERPROFILE: tmp() } });
  expect(own.status).toBe(2);
  expect(own.stderr).toMatch(/watch[^\n]*--max <n>/);
  const all = spawnSync(process.execPath, ["src/cli.ts"], { cwd: root, encoding: "utf8", env: { ...process.env, HOME: tmp(), USERPROFILE: tmp() } });
  expect(all.status).toBe(2);
  expect(all.stderr).toMatch(/lightsout watch[^\n]*--max <n>/);
});

test("the README lists --max next to watch", () => {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  expect(readme).toMatch(/lightsout watch[^\n]*--max/);
});
