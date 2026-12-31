// What these tests do NOT cover: the exact wording or layout of the stage and "wrong" lines (only that the stage
// name, its summed cost and time, and the "<n> of <m>" counts appear on one line), how stage cost is captured inside
// run.ts while a real pipeline runs, the order of stages, and the `mark` usage text. The stored field names
// (`stages`, `markedWrong`) are the tests' assumption of the record layout.
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { Target } from "./config.ts";
import { outcomeLines } from "./report.ts";
import { saveTask, listTasks, type TaskRecord } from "./task.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const NOW = Date.parse("2026-12-15T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const target = () => Target.parse({ path: tmp(), base: "main" });
const cli = join(dirname(fileURLToPath(import.meta.url)), "cli.ts");

let n = 0;
function rec(over: Record<string, unknown>, age = 1): TaskRecord {
  const id = `20261214${String(++n).padStart(6, "0")}-t${n}`;
  return {
    target: "demo", runId: id, task: { id: String(n), title: `Task ${n}`, body: "", source: "text" },
    state: "done", branch: `lightsout/${id}`, worktree: "/x", base: "main", runDir: "/x/run", costUsd: 1,
    history: [{ state: "intake", at: daysAgo(age) }], ...over,
  } as TaskRecord;
}
const stage = (costUsd: number, seconds: number) => ({ costUsd, seconds });
const lineFor = (lines: string[], word: string) => lines.find((l) => l.toLowerCase().includes(word));

test("acceptance: cost and time per stage are summed over Tasks and shown, old Tasks left out", () => {
  const home = tmp();
  saveTask(rec({ merged: true, costUsd: 3, stages: { seal: stage(0.3, 60), build: stage(2, 600), repair: stage(0.7, 120) } }), home);
  saveTask(rec({ merged: true, costUsd: 2, stages: { seal: stage(0.1, 30), build: stage(1.5, 300), review: stage(0.4, 90) } }), home);
  saveTask(rec({ merged: true, costUsd: 50, stages: { seal: stage(25, 7200) } }, 40), home);
  const lines = outcomeLines("demo", target(), home, NOW, 30);
  const seal = lineFor(lines, "seal")!;
  expect(seal).toContain("$0.40");
  expect(seal).toMatch(/90s|1m ?30s|1\.5 ?min|1:30/);
  expect(seal).not.toContain("25");
  const build = lineFor(lines, "build")!;
  expect(build).toContain("$3.50");
  expect(build).toMatch(/900s|15m|15 ?min|15:00/);
  expect(lineFor(lines, "repair")).toContain("$0.70");
  expect(lineFor(lines, "review")).toContain("$0.40");
});

test("clean control: old records without stage data load, and the existing lines keep their text", () => {
  const home = tmp();
  saveTask(rec({ merged: true, costUsd: 0.4 }), home);
  saveTask(rec({ merged: true, costUsd: 0.6 }), home);
  saveTask(rec({ state: "stopped", reason: "Task budget of $6 used up", costUsd: 2 }), home);
  const lines = outcomeLines("demo", target(), home, NOW, 30);
  expect(lines[0]).toBe("Tasks 3: merged 2, held 0, stopped 1, other 0");
  expect(lines[1]).toBe("cost $3.00 total, $0.50 per merged Task, $2.00 on Tasks that didn't merge");
  // no stage data was recorded, so no stage figure is made up
  expect(lineFor(lines, "seal")).toBeUndefined();
  expect(lineFor(lines, "build")).toBeUndefined();
});

test("worst wrong answer: only marked held/stopped Tasks count as wrongly rejected, each once", () => {
  const home = tmp();
  saveTask(rec({ state: "stopped", reason: "sealed tests failed", markedWrong: true }), home);
  saveTask(rec({ mergeHeld: "touches src/gate.ts", markedWrong: true }), home);
  saveTask(rec({ state: "stopped", reason: "Task budget of $6 used up" }), home); // rejected, not marked
  saveTask(rec({ merged: true }), home); // never rejected
  const lines = outcomeLines("demo", target(), home, NOW, 30);
  const wrong = lines.find((l) => /wrong/i.test(l))!;
  expect(wrong).toBeDefined();
  expect(wrong).toContain("2 of 3");
});

test("clean control: nothing marked reports zero wrong rejections, not a flag on everything", () => {
  const home = tmp();
  saveTask(rec({ state: "stopped", reason: "agent timed out" }), home);
  saveTask(rec({ mergeHeld: "touches src/gate.ts" }), home);
  const wrong = outcomeLines("demo", target(), home, NOW, 30).find((l) => /wrong/i.test(l));
  expect(wrong).toBeDefined();
  expect(wrong).toContain("0 of 2");
});

function mark(home: string, ...args: string[]) {
  return spawnSync("node", [cli, "mark", ...args], { encoding: "utf8", env: { ...process.env, USERPROFILE: home, HOME: home } });
}

test("`mark <target> <runId> wrong` marks a stopped Task, and report counts it", () => {
  const home = tmp();
  const dotHome = join(home, ".lightsout");
  const a = rec({ state: "stopped", reason: "sealed tests failed" });
  const b = rec({ mergeHeld: "touches src/gate.ts" });
  saveTask(a, dotHome);
  saveTask(b, dotHome);
  const r = mark(home, "demo", a.runId, "wrong");
  expect(r.status).toBe(0);
  const marked = listTasks("demo", dotHome);
  expect(marked.find((t) => t.runId === a.runId)).toMatchObject({ markedWrong: true });
  expect(marked.find((t) => t.runId === b.runId)).not.toMatchObject({ markedWrong: true });
  const wrong = outcomeLines("demo", target(), dotHome, Date.now(), 30).find((l) => /wrong/i.test(l));
  expect(wrong).toContain("1 of 2");
});

test("`mark` refuses a merged Task, an unknown run id, and a word other than wrong", () => {
  const home = tmp();
  const dotHome = join(home, ".lightsout");
  const merged = rec({ merged: true });
  const stopped = rec({ state: "stopped", reason: "x" });
  saveTask(merged, dotHome);
  saveTask(stopped, dotHome);
  expect(mark(home, "demo", merged.runId, "wrong").status).not.toBe(0);
  expect(mark(home, "demo", "no-such-run", "wrong").status).not.toBe(0);
  expect(mark(home, "demo", stopped.runId, "right").status).not.toBe(0);
  const all = listTasks("demo", dotHome);
  expect(all.some((t) => (t as { markedWrong?: boolean }).markedWrong)).toBe(false);
});
