import { readFileSync, readdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { AgentRun } from "./agent.ts";
import { markSeen } from "./agent-runner.ts";
import { readOutput } from "./agent.ts";
import type { Target } from "./config.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import { advance, start, type Deps } from "./run.ts";
import { newSealMarker, stripSealMarker, withSealMarker } from "./sealmark.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const run = (text: string, extra: Partial<AgentRun> = {}): AgentRun => ({ ok: true, reason: "", costUsd: 0.5, sessionId: "s1", text, stdout: "{}", stderr: "", ...extra });

test("the marker is added to a stored file and stripped again, byte for byte", () => {
  const m = newSealMarker();
  const orig = Buffer.from("test('a', () => {});\n");
  const stored = withSealMarker(orig, m);
  expect(stored.toString()).toContain(m);
  expect(stripSealMarker(stored).equals(orig)).toBe(true);
  expect(stripSealMarker(orig).equals(orig)).toBe(true);
});

test("the runner flags the result when the marker was seen, and readOutput reads the flag", () => {
  const flagged = markSeen('{"type":"result","is_error":false,"result":"x"}');
  expect(readOutput(flagged).sealedSeen).toBe(true);
  expect(readOutput('{"type":"result","is_error":false,"result":"x"}').sealedSeen).toBeUndefined();
});

function build(behaviour: (cwd: string, runDir: string) => Partial<AgentRun>) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const merges: string[] = [];
  const markers: (string | undefined)[] = [];
  let runDir = "";
  const deps: Deps = {
    agent: (opts) => {
      markers.push(opts.sealMarker);
      if (opts.prompt.includes("acceptance tests")) {
        writeFileSync(join(opts.cwd, "x.test.js"), "process.exit(require('fs').existsSync('feature.txt') ? 0 : 1)");
        return run(JSON.stringify({ files: ["x.test.js"] }));
      }
      writeFileSync(join(opts.cwd, "feature.txt"), "x");
      const extra = behaviour(opts.cwd, runDir);
      git(opts.cwd, ["add", "-A"]);
      git(opts.cwd, ["commit", "-q", "-m", "work"]);
      return run(JSON.stringify({ summary: "done", assumptions: [] }), extra);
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
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: true, hold: [], sealed: { run: "node {files}" }, notify: [], ask: { timeoutHours: 8 }, setup: [], gate: [], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 } } as unknown as Target;
  const rec = start("t", target, "Add a thing", home, deps);
  rec.task.source = "github:5";
  runDir = rec.runDir;
  const out = advance(rec, target, home, deps);
  return { out, merges, markers };
}

test("a normal build is not flagged and merges; the stored file has a marker, the worktree copy not", () => {
  const b = build(() => ({}));
  expect(b.out.sealPeek).toBeUndefined();
  expect(b.out.mergeHeld).toBeUndefined();
  expect(b.merges).toEqual(["https://x/pr/1"]);
  expect(b.out.sealMarker).toMatch(/^lightsout-sealed-marker:/);
  expect(readFileSync(join(b.out.runDir, "sealed", "x.test.js"), "utf8")).toContain(b.out.sealMarker!);
  expect(b.markers.at(-1)).toBe(b.out.sealMarker);
  expect(b.markers[0]).toBeUndefined(); // the sealer runs before the marker exists
});

test("a build that commits a copy of the stored sealed file is flagged and held", () => {
  const b = build((cwd, runDir) => {
    writeFileSync(join(cwd, "peeked.txt"), readFileSync(join(runDir, "sealed", "x.test.js")));
    return {};
  });
  expect(b.out.sealPeek).toEqual(["the commits"]);
  expect(b.out.mergeHeld).toContain("may have read the sealed tests");
  expect(b.merges).toEqual([]);
});

test("a build whose tool calls or output showed the marker is flagged and held", () => {
  const b = build(() => ({ sealedSeen: true }));
  expect(b.out.sealPeek).toEqual(["the agent's tool calls or output"]);
  expect(b.out.mergeHeld).toContain("may have read the sealed tests");
  expect(b.merges).toEqual([]);
  expect(readdirSync(b.out.runDir)).toContain("sealed");
});
