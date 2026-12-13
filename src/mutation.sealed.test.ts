// Sealed acceptance tests for the sealed-test strength score (planting single-edit bugs in verify).
// NOT covered: the 10-minute total time limit and the `cutShort: true` report (needs a clock or a very slow
// sealed command); every individual edit pair (only `>=`->`<`, an integer -> `n + 1` and `true`->`false` are
// exercised); the exact order of the planted list beyond "file and line order, round-robin across files";
// Azure or commit-only delivery; the README and spec text; `loadTarget` parsing of `sealed.mutants`.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { advance, start, type Deps } from "./run.ts";
import { loadTaskRecord } from "./task.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const fwd = (p: string) => p.replaceAll("\\", "/");
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
const put = (root: string, files: Record<string, string>) => {
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), c);
  }
};

type Mutation = { planted: number; caught: number; survived: { file: string; line: number; from: string; to: string }[]; cutShort: boolean };

/** `sealed` files are what the sealer writes; `build` what the builder commits; `base` is already on main. Every run of a
 *  sealed test appends a line to the counter file, so the number of runs can be compared. */
function scenario(o: { base?: Record<string, string>; sealed?: Record<string, string>; build: Record<string, string>; mutants?: number; merge?: boolean; noSealed?: boolean }) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  if (o.base) put(repo, o.base);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const counter = fwd(join(tmp(), "runs.txt"));
  const bodies: string[] = [];
  const merges: string[] = [];
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("acceptance tests")) {
        const files = Object.fromEntries(Object.entries(o.sealed ?? {}).map(([p, c]) => [p, `require("fs").appendFileSync(${JSON.stringify(counter)}, "x\\n");\n${c}`]));
        put(opts.cwd, files);
        return agentRun(JSON.stringify({ files: Object.keys(files) }));
      }
      put(opts.cwd, o.build);
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return agentRun(JSON.stringify({ summary: "did it", assumptions: [] }));
    },
    gate: () => ({ ok: true, output: "gate output", costUsd: 0, reason: "" }),
    deliver: (d) => (bodies.push(d.body), "https://x/pr/1"),
    merge: (_cwd, pr) => void merges.push(pr),
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const sealed = o.noSealed ? {} : { sealed: { run: "node {files}", ...(o.mutants === undefined ? {} : { mutants: o.mutants }) } };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: o.merge ?? false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, ...sealed } as unknown as Target;
  const run = () => {
    const rec = start("t", target, "Add a thing", home, deps);
    const out = advance(rec, target, home, deps);
    const saved = loadTaskRecord("t", rec.runId, home) as unknown as { mutation?: Mutation; head?: string; merged?: boolean };
    const runs = existsSync(counter) ? readFileSync(counter, "utf8").split("\n").filter(Boolean).length : 0;
    return { rec: saved, out, body: bodies[0] ?? "", runs, merges, repo };
  };
  return { run };
}

// A source file whose only plantable line is line 6 (`true`); the comment lines and the test file hold `true` too.
const FLAG_BUILD = {
  "src/flag.js": "// the flag stays true\n/*\n# true\n * true\n*/\nexports.enabled = true;\n",
  "src/flag.test.js": "const x = true;\n",
  "tests/helper.js": "exports.y = true;\n",
};
const FLAG_BASE = { "src/old.js": "exports.old = true;\n" };
const STRONG_FLAG = { "src/flag.sealed.test.js": `if (require("./flag.js").enabled !== true) process.exit(1);\n` };
const WEAK_FLAG = { "src/flag.sealed.test.js": `require("./flag.js");\n` };

const SECTION = "## Sealed test strength";

test("a sealed test that checks the behaviour catches the planted flip: 1 of 1, nothing survived", () => {
  const r = scenario({ base: FLAG_BASE, sealed: STRONG_FLAG, build: FLAG_BUILD }).run();
  expect(r.out).toMatchObject({ state: "done" });
  // Comment lines, the test files, the sealed file and the unchanged old.js hold `true` but are not planted.
  expect(r.rec.mutation).toEqual({ planted: 1, caught: 1, survived: [], cutShort: false });
  expect(r.body).toContain(SECTION);
  expect(r.body).toMatch(/caught 1 of 1 planted bugs?/i);
});

test("a sealed test that passes whatever the code does: the planted bug survives, and the Task still ships and merges", () => {
  const r = scenario({ base: FLAG_BASE, sealed: WEAK_FLAG, build: FLAG_BUILD, merge: true }).run();
  expect(r.out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  expect(r.merges).toEqual(["https://x/pr/1"]);
  expect(r.rec.merged).toBe(true);
  expect(r.rec.mutation).toEqual({ planted: 1, caught: 0, survived: [{ file: "src/flag.js", line: 6, from: "true", to: "false" }], cutShort: false });
  expect(r.body).toContain(SECTION);
  expect(r.body).toMatch(/caught 0 of 1 planted bugs?/i);
  expect(r.body).toContain("src/flag.js:6");
  expect(r.body).toMatch(/true`?\s*→\s*`?false/);
  expect(r.body).toMatch(/changes nothing/i);
});

test("a test that catches the comparison flip but not the integer edit: only the integer survives", () => {
  const build = { "src/age.js": "function isAdult(age) {\n  return age >= 18;\n}\nmodule.exports = { isAdult };\n" };
  const sealed = { "src/age.sealed.test.js": `const { isAdult } = require("./age.js");\nif (isAdult(30) !== true || isAdult(5) !== false) process.exit(1);\n` };
  const r = scenario({ sealed, build }).run();
  expect(r.out.state).toBe("done");
  expect(r.rec.mutation!.planted).toBeGreaterThanOrEqual(2);
  expect(r.rec.mutation!.caught).toBe(r.rec.mutation!.planted - 1);
  expect(r.rec.mutation!.survived).toEqual([{ file: "src/age.js", line: 2, from: "18", to: "18 + 1" }]);
});

test("a test that pins the boundary catches every edit on a changed comparison", () => {
  const build = { "src/age.js": "function isAdult(age) {\n  return age >= 18;\n}\nmodule.exports = { isAdult };\n" };
  const sealed = { "src/age.sealed.test.js": `const { isAdult } = require("./age.js");\nif (isAdult(18) !== true || isAdult(17) !== false || isAdult(30) !== true) process.exit(1);\n` };
  const r = scenario({ sealed, build }).run();
  expect(r.rec.mutation!.planted).toBeGreaterThanOrEqual(2);
  expect(r.rec.mutation!.caught).toBe(r.rec.mutation!.planted);
  expect(r.rec.mutation!.survived).toEqual([]);
  expect(r.body).toMatch(new RegExp(`caught ${r.rec.mutation!.planted} of ${r.rec.mutation!.planted} planted bugs`, "i"));
});

test("sealed.mutants caps the bugs, spread round-robin across files, and the same Task gives the same list", () => {
  const lines = "exports.a = true;\nexports.b = true;\nexports.c = true;\n";
  const build = { "src/a.js": lines, "src/b.js": lines };
  const sealed = { "src/both.sealed.test.js": `require("./a.js"); require("./b.js");\n` };
  const one = scenario({ sealed, build, mutants: 2 }).run();
  const two = scenario({ sealed, build, mutants: 2 }).run();
  const key = (m: Mutation) => m.survived.map((s) => `${s.file}:${s.line}`).sort();
  expect(one.rec.mutation).toMatchObject({ planted: 2, caught: 0 });
  expect(key(one.rec.mutation!)).toEqual(["src/a.js:1", "src/b.js:1"]);
  expect(key(two.rec.mutation!)).toEqual(key(one.rec.mutation!));
});

test("the default cap is 10 bugs", () => {
  const build = { "src/many.js": Array.from({ length: 15 }, (_, i) => `exports.v${i} = true;`).join("\n") + "\n" };
  const sealed = { "src/many.sealed.test.js": `require("./many.js");\n` };
  const r = scenario({ sealed, build }).run();
  expect(r.rec.mutation).toMatchObject({ planted: 10, caught: 0, cutShort: false });
  expect(r.rec.mutation!.survived).toHaveLength(10);
});

test("each bug is a run of the sealed command: mutants 0 plants nothing, adds no section, and the Task is unchanged", () => {
  const off = scenario({ base: FLAG_BASE, sealed: WEAK_FLAG, build: FLAG_BUILD, mutants: 0 }).run();
  const on = scenario({ base: FLAG_BASE, sealed: WEAK_FLAG, build: FLAG_BUILD }).run();
  expect(off.out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  expect(off.body).not.toContain(SECTION);
  expect(off.body).not.toMatch(/planted/i);
  expect(off.rec.mutation?.planted ?? 0).toBe(0);
  expect(on.runs - off.runs).toBe(1);
});

test("a Task with no sealed tests runs no mutation step", () => {
  const r = scenario({ noSealed: true, build: FLAG_BUILD }).run();
  expect(r.out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  expect(r.rec.mutation).toBeUndefined();
  expect(r.body).not.toContain(SECTION);
});

test("no candidate line: the section says so in one line and nothing is planted", () => {
  const build = { "src/notes.js": "// true or false\n/*\n# true\n * true\n*/\n", "src/x.test.js": "const t = true;\n" };
  const r = scenario({ sealed: { "src/notes.sealed.test.js": `require("./notes.js");\n` }, build }).run();
  expect(r.out.state).toBe("done");
  expect(r.rec.mutation!.planted).toBe(0);
  expect(r.body).toContain(SECTION);
  expect(r.body).toMatch(/no (candidate )?lines?/i);
  expect(r.body).not.toMatch(/caught \d+ of/i);
});

test("the agent's branch is untouched and no scratch checkout is left behind", () => {
  const r = scenario({ base: FLAG_BASE, sealed: STRONG_FLAG, build: FLAG_BUILD }).run();
  expect(git(r.repo, ["show", `${r.rec.head}:src/flag.js`])).toContain("exports.enabled = true;");
  expect(git(r.repo, ["show", `${r.rec.head}:src/flag.js`])).not.toContain("false");
  expect(git(r.repo, ["status", "--porcelain"])).toBe("");
  const list = git(r.repo, ["worktree", "list", "--porcelain"]);
  expect(list).not.toMatch(/lightsout-fresh|mutat/i);
  expect(list.split("\n").filter((l) => l.startsWith("worktree "))).toHaveLength(1);
});
