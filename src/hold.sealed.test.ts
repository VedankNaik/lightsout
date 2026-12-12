import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { mergeHoldReason } from "./hold.ts";
import { advance, start, type Deps } from "./run.ts";
import { loadTask } from "./intake.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

type Hold = (files: { status: string; path: string }[], hold?: string[]) => string | undefined;
const hold = mergeHoldReason as unknown as Hold;
const M = (path: string) => ({ status: "M", path });

test("hold list: an exact path matches", () => {
  expect(hold([M("src/gate.ts")], ["src/gate.ts", "src/git.ts"])).toBe("touches safety-critical files: src/gate.ts");
});

test("hold list: a folder prefix matches everything under it", () => {
  expect(hold([M("core/a/b.ts"), { status: "A", path: "core/c.ts" }], ["core/"])).toBe("touches safety-critical files: core/a/b.ts, core/c.ts");
});

test("hold list: a deletion matches", () => {
  expect(hold([{ status: "D", path: "src/gate.ts" }], ["src/gate.ts"])).toBe("touches safety-critical files: src/gate.ts");
});

test("hold list: a path outside the list does not hold", () => {
  expect(hold([M("src/run.ts"), M("src/gate.tsx"), M("core2/a.ts")], ["src/gate.ts", "core/"])).toBeUndefined();
});

test("hold list: empty or missing list changes nothing", () => {
  expect(hold([M("src/gate.ts")], [])).toBeUndefined();
  expect(hold([M("src/gate.ts")])).toBeUndefined();
  expect(hold([M("package.json")], [])).toBe("touches dependencies: package.json");
});

test("hold list: existing reasons come first", () => {
  expect(hold([M("package.json"), M("src/gate.ts")], ["src/gate.ts"])).toBe("touches dependencies: package.json");
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const agentRun = (text: string): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "" });

test("run: a Target with a hold list ships a draft PR held, and does not merge", () => {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const merges: string[] = [];
  const deps: Deps = {
    agent: (opts) => {
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), `require("fs").existsSync("guard/core.txt") || process.exit(1)`);
        return agentRun(JSON.stringify({ files: ["x.test.js"] }));
      }
      mkdirSync(dirname(join(opts.cwd, "guard/core.txt")), { recursive: true });
      writeFileSync(join(opts.cwd, "guard/core.txt"), "x");
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return agentRun(JSON.stringify({ summary: "did it", assumptions: [] }));
    },
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }),
    deliver: () => "https://x/pr/1",
    merge: (_r, url) => void merges.push(url),
    post: (_c, _s, _t, id) => id ?? "99",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: true, hold: ["guard/core.txt"], sealed: { run: "node {files}" }, notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 } } as unknown as Target;
  const rec = start("t", target, "Add a thing", home, deps);
  rec.task.source = "github:5";
  const out = advance(rec, target, home, deps);
  expect(out).toMatchObject({ state: "done", pr: "https://x/pr/1", mergeHeld: "touches safety-critical files: guard/core.txt" });
  expect(out.merged).toBeUndefined();
  expect(merges).toEqual([]);
});
