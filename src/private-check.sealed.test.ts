// Sealed acceptance tests for ADR 0006's private check (lightsout #86).
// NOT covered: the first real check program; credentials hygiene of the check's environment; the check
// running in a Task with delivery "commit"; the hold list / #85 config-name hold; how long a timeout takes
// (only exit codes and a missing program are exercised); the README, spec and ADR text.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { loadTarget, type Target } from "./config.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { advance, start, type Deps } from "./run.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const fwd = (p: string) => p.replaceAll("\\", "/");
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });
const result = () => JSON.stringify({ summary: "did it", assumptions: [] });

/** A check program outside the Target: logs what it sees to calls.jsonl, exits with codes[callIndex] (the last one repeats). */
function checkProgram(codes: number[]) {
  const dir = tmp();
  const log = fwd(join(dir, "calls.jsonl"));
  writeFileSync(join(dir, "check.js"), `
const fs = require("fs");
const LOG = ${JSON.stringify(log)};
const codes = ${JSON.stringify(codes)};
const calls = fs.existsSync(LOG) ? fs.readFileSync(LOG, "utf8").split("\\n").filter(Boolean).length : 0;
fs.appendFileSync(LOG, JSON.stringify({ base: process.env.LIGHTSOUT_BASE ?? null, sealed: process.env.LIGHTSOUT_SEALED_RUN ?? null, hasA: fs.existsSync("a.txt") }) + "\\n");
console.log("inspecting the change");
console.error("verdict number " + calls);
process.exit(codes[Math.min(calls, codes.length - 1)]);
`);
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { base: string | null; sealed: string | null; hasA: boolean }) : []);
  return { command: `node "${fwd(join(dir, "check.js"))}"`, calls };
}

function setup(o: { privateCheck?: string; sealed?: boolean; gate?: string[] }) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const prompts: string[] = [];
  const bodies: string[] = [];
  let repairs = 0;
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), `require("fs").existsSync("a.txt") || process.exit(1)`);
        return agentRun(JSON.stringify({ files: ["x.test.js"] }));
      }
      if (opts.resume) {
        repairs++;
        prompts.push(opts.prompt);
        writeFileSync(join(opts.cwd, `repair${repairs}.txt`), "r");
        git(opts.cwd, ["add", "-A"]);
        git(opts.cwd, ["commit", "-q", "-m", "repair"]);
        return agentRun(result());
      }
      writeFileSync(join(opts.cwd, "a.txt"), "a");
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return agentRun(result());
    },
    gate: () => ({ ok: true, output: "gate output", costUsd: 0, reason: "" }),
    deliver: (d) => (bodies.push(d.body), "https://x/pr/1"),
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [], gate: o.gate ?? [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, ...(o.sealed ? { sealed: { run: "node {files}" } } : {}), ...(o.privateCheck ? { privateCheck: o.privateCheck } : {}) } as unknown as Target;
  const run = () => {
    const rec = start("t", target, "Add a thing", home, deps);
    return { rec, out: advance(rec, target, home, deps) };
  };
  return { repo, home, prompts, bodies, run };
}

// --- verdicts ---

test("accepted: exit 0 ships the PR, the PR body says the private check accepted, and the output is in fresh.log", () => {
  const c = checkProgram([0]);
  const s = setup({ privateCheck: c.command });
  const { rec, out } = s.run();
  expect(out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  expect(c.calls()).toHaveLength(1);
  expect(c.calls()[0].hasA).toBe(true); // ran in the checkout that holds the commit
  expect(s.bodies).toHaveLength(1);
  expect(s.bodies[0]).toContain("clean checkout");
  expect(s.bodies[0]).toMatch(/private check accepted/i);
  const log = readFileSync(join(rec.runDir, "fresh.log"), "utf8");
  expect(log).toContain("inspecting the change");
  expect(log).toContain("verdict number 0"); // stderr too
});

test("control: no privateCheck ships as before and the body does not mention a private check", () => {
  const s = setup({});
  const { out } = s.run();
  expect(out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  expect(s.bodies[0]).toContain("clean checkout");
  expect(s.bodies[0]).not.toMatch(/private check/i);
});

test("repair: exit 1 gets one repair round whose prompt carries the check output, then exit 0 ships", () => {
  const c = checkProgram([1, 0]);
  const s = setup({ privateCheck: c.command });
  const { out } = s.run();
  expect(out).toMatchObject({ state: "done", pr: "https://x/pr/1" });
  expect(c.calls()).toHaveLength(2);
  expect(s.prompts).toHaveLength(1);
  expect(s.prompts[0]).toMatch(/private check/i);
  expect(s.prompts[0]).toContain("inspecting the change");
  expect(s.prompts[0]).toContain("verdict number 0");
  expect(s.prompts[0]).not.toContain("not in the commit"); // not the "files missing from the commit" prompt
  expect(s.bodies[0]).toMatch(/private check accepted/i);
});

test("repair: exit 1 twice stops the Task after exactly one round, with no PR", () => {
  const c = checkProgram([1, 1]);
  const s = setup({ privateCheck: c.command });
  const { out } = s.run();
  expect(out.state).toBe("stopped");
  expect(s.prompts).toHaveLength(1);
  expect(c.calls()).toHaveLength(2);
  expect(s.bodies).toEqual([]);
  expect(out.pr).toBeUndefined();
});

test("refused: exit 2 stops with the last output line as the reason, no repair round, no PR", () => {
  const c = checkProgram([2]);
  const s = setup({ privateCheck: c.command });
  const { out } = s.run();
  expect(out.state).toBe("stopped");
  expect(out.reason).toBe("private check refused: verdict number 0");
  expect(s.prompts).toEqual([]);
  expect(c.calls()).toHaveLength(1);
  expect(s.bodies).toEqual([]);
  expect(out.pr).toBeUndefined();
});

test("refused: any other exit code (3) fails closed", () => {
  const c = checkProgram([3]);
  const s = setup({ privateCheck: c.command });
  const { out } = s.run();
  expect(out.state).toBe("stopped");
  expect(out.reason).toMatch(/^private check refused: /);
  expect(s.prompts).toEqual([]);
  expect(s.bodies).toEqual([]);
});

test("refused: a missing program fails closed", () => {
  const s = setup({ privateCheck: "lightsout-no-such-check-program-86 --flag" });
  const { out } = s.run();
  expect(out.state).toBe("stopped");
  expect(out.reason).toMatch(/^private check refused: /);
  expect(s.prompts).toEqual([]);
  expect(s.bodies).toEqual([]);
});

// --- what the check sees, and when it runs ---

test("env: LIGHTSOUT_BASE is the base commit sha and LIGHTSOUT_SEALED_RUN is empty without sealed tests", () => {
  const c = checkProgram([0]);
  const s = setup({ privateCheck: c.command });
  const baseSha = git(s.repo, ["rev-parse", "main"]).trim();
  expect(baseSha).toMatch(/^[0-9a-f]{40}$/);
  s.run();
  expect(c.calls()[0].base).toBe(baseSha);
  expect(c.calls()[0].sealed).toBe("");
});

test("env: LIGHTSOUT_SEALED_RUN is the sealed command with {files} filled in", () => {
  const c = checkProgram([0]);
  const s = setup({ privateCheck: c.command, sealed: true });
  const { out } = s.run();
  expect(out.state).toBe("done");
  expect(c.calls()[0].sealed).toBe('node "x.test.js"');
});

test("order: the check does not run when the Gate fails in the fresh checkout", () => {
  const c = checkProgram([0]);
  const s = setup({ privateCheck: c.command, gate: [`node -e "process.exit(1)"`] });
  const { out } = s.run();
  expect(out.state).toBe("stopped");
  expect(c.calls()).toEqual([]);
  expect(s.bodies).toEqual([]);
});

// --- config ---

function targetFile(path: string, extra: Record<string, unknown>) {
  const f = join(tmp(), "target.json");
  writeFileSync(f, JSON.stringify({ path, ...extra }));
  return f;
}

test("config: a privateCheck outside the Target's path loads and keeps its whole command line", () => {
  const repo = tmp();
  const outside = fwd(join(tmp(), "check.js"));
  const cmd = `node ${outside} --strict`;
  expect((loadTarget(targetFile(repo, { privateCheck: cmd })) as { privateCheck?: string }).privateCheck).toBe(cmd);
  expect((loadTarget(targetFile(repo, {})) as { privateCheck?: string }).privateCheck).toBeUndefined();
});

test("config: a privateCheck whose first word is inside the Target's path fails to load", () => {
  const repo = tmp();
  mkdirSync(join(repo, "tools"), { recursive: true });
  expect(() => loadTarget(targetFile(repo, { privateCheck: `${fwd(join(repo, "tools", "check.sh"))} --strict` }))).toThrow(/privateCheck/);
  expect(() => loadTarget(targetFile(repo, { privateCheck: fwd(join(repo, "check.sh")) }))).toThrow(/privateCheck/);
});
