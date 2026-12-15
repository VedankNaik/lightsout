// What these tests do NOT cover: the `report` CLI wiring and usage text in src/cli.ts, the exact wording of the
// "<reason> <count>" pairs inside the held/stopped lines (only that the reason text and count appear), the "other"
// bucket wording when it is 0, hand-written fix PRs beyond one plain commit, and revert detection over a remote or via gh.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import { Target } from "./config.ts";
import { git } from "./git.ts";
import { saveTask, type TaskRecord } from "./task.ts";
import { outcomeLines } from "./report.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const NOW = Date.parse("2026-12-15T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

function repo(): string {
  const r = tmp();
  git(r, ["init", "-q", "-b", "main"]);
  writeFileSync(join(r, "a.txt"), "a\n");
  git(r, ["add", "."]);
  git(r, ["commit", "-q", "-m", "one"]);
  return r;
}
const target = (path: string) => Target.parse({ path, base: "main" });

let n = 0;
function rec(over: Partial<TaskRecord> & { started?: number; states?: TaskRecord["state"][] }): TaskRecord {
  const { started = 1, states, ...rest } = over;
  const id = `20261201${String(++n).padStart(6, "0")}-t${n}`;
  return {
    target: "demo",
    runId: id,
    task: { id: String(n), title: `Task ${n}`, body: "", source: "text" },
    state: "done",
    branch: `lightsout/${id}`,
    worktree: "/x",
    base: "main",
    runDir: "/x/run",
    costUsd: 0.1,
    history: (states ?? ["intake", "done"]).map((s) => ({ state: s, at: daysAgo(started) })),
    ...rest,
  } as TaskRecord;
}
const seed = (home: string, ...rs: TaskRecord[]) => rs.forEach((r) => saveTask(r, home));

test("acceptance: counts, cost per merged Task, and the 40-day-old Task is left out", () => {
  const home = tmp();
  seed(
    home,
    rec({ merged: true, costUsd: 0.4 }),
    rec({ merged: true, costUsd: 0.6 }),
    rec({ state: "ship", mergeHeld: "touches src/gate.ts", costUsd: 0.7, states: ["intake", "ship"] }),
    rec({ state: "stopped", reason: "Task budget of $6 used up", costUsd: 0.3, states: ["intake", "stopped"] }),
    rec({ merged: true, costUsd: 9, started: 40 }),
  );
  const lines = outcomeLines("demo", target(repo()), home, NOW, 30);
  expect(lines[0]).toMatch(/^Tasks 4: merged 2, held 1, stopped 1/);
  expect(lines).toContain("cost $2.00 total, $0.50 per merged Task, $1.00 on Tasks that didn't merge");
  expect(lines.some((l) => /^held 1: .*touches src\/gate\.ts/.test(l))).toBe(true);
  expect(lines.some((l) => /^stopped 1: .*Task budget of \$6 used up/.test(l))).toBe(true);
  expect(lines.some((l) => l.startsWith("waited for a person"))).toBe(false);
  expect(lines).toContain("reverted 0 of 2 merged (0%)");
});

test("empty window: exactly one line", () => {
  const home = tmp();
  expect(outcomeLines("demo", target(repo()), home, NOW, 30)).toEqual(["no Tasks in the last 30 days"]);
  seed(home, rec({ merged: true, started: 40 }));
  expect(outcomeLines("demo", target(repo()), home, NOW, 30)).toEqual(["no Tasks in the last 30 days"]);
  expect(outcomeLines("demo", target(repo()), home, NOW, 7)).toEqual(["no Tasks in the last 7 days"]);
});

test("window is set by the first history entry, and days is honoured", () => {
  const home = tmp();
  seed(home, rec({ merged: true, started: 10, states: ["intake", "done"] }));
  const r = rec({ merged: true, states: ["intake", "done"] });
  r.history = [{ state: "intake", at: daysAgo(10) }, { state: "done", at: daysAgo(1) }];
  seed(home, r);
  expect(outcomeLines("demo", target(repo()), home, NOW, 7)).toEqual(["no Tasks in the last 7 days"]);
  expect(outcomeLines("demo", target(repo()), home, NOW, 14)[0]).toMatch(/^Tasks 2: merged 2/);
});

test("other Targets' Tasks and bench records are not counted", () => {
  const home = tmp();
  seed(home, rec({ merged: true, costUsd: 1 }), rec({ target: "elsewhere", merged: true, costUsd: 50 }));
  const benchDir = tmp();
  saveTask(rec({ merged: true, costUsd: 70, bench: true, runDir: benchDir }), home);
  const lines = outcomeLines("demo", target(repo()), home, NOW, 30);
  expect(lines[0]).toMatch(/^Tasks 1: merged 1/);
  expect(lines).toContain("cost $1.00 total, $1.00 per merged Task, $0.00 on Tasks that didn't merge");
});

test("held and stopped lines: distinct reasons with counts, cut to 60 characters; waited counts any waiting entry", () => {
  const home = tmp();
  const long = "r".repeat(59) + "S" + "TAIL";
  seed(
    home,
    rec({ state: "ship", mergeHeld: long, states: ["intake", "ship"] }),
    rec({ state: "ship", mergeHeld: long, states: ["intake", "ship"] }),
    rec({ state: "ship", mergeHeld: "touches package.json", states: ["intake", "ship"] }),
    rec({ state: "stopped", reason: "gate failed", states: ["intake", "waiting", "build", "stopped"] }),
    rec({ merged: true, states: ["intake", "waiting", "build", "done"] }),
    rec({ state: "build", states: ["intake", "build"] }),
  );
  const lines = outcomeLines("demo", target(repo()), home, NOW, 30);
  expect(lines[0]).toBe("Tasks 6: merged 1, held 3, stopped 1, other 1");
  const held = lines.find((l) => l.startsWith("held 3:"))!;
  expect(held).toContain("r".repeat(59) + "S");
  expect(held).not.toContain("r".repeat(59) + "ST");
  expect(held).toContain("touches package.json");
  expect(held).toMatch(/2/);
  expect(lines.find((l) => l.startsWith("stopped 1:"))).toContain("gate failed");
  expect(lines).toContain("waited for a person 2");
});

test("held, stopped and waited lines are left out when 0", () => {
  const home = tmp();
  seed(home, rec({ merged: true, costUsd: 0.5 }), rec({ merged: true, costUsd: 0.3 }));
  const lines = outcomeLines("demo", target(repo()), home, NOW, 30);
  expect(lines.filter((l) => /^(held|stopped|waited)/.test(l))).toEqual([]);
  expect(lines).toContain("cost $0.80 total, $0.40 per merged Task, $0.00 on Tasks that didn't merge");
});

function mergedBranch(r: string, name: string): { head: string; merge: string } {
  git(r, ["checkout", "-q", "-b", name]);
  writeFileSync(join(r, `${name}.txt`), name);
  git(r, ["add", "."]);
  git(r, ["commit", "-q", "-m", `work ${name}`]);
  const head = git(r, ["rev-parse", "HEAD"]);
  git(r, ["checkout", "-q", "main"]);
  git(r, ["merge", "-q", "--no-ff", "-m", `Merge ${name}`, name]);
  return { head, merge: git(r, ["rev-parse", "HEAD"]) };
}

test("revert: a merged Task whose merge commit was reverted counts", () => {
  const r = repo();
  const m = mergedBranch(r, "feat");
  const home = tmp();
  seed(home, rec({ merged: true, head: m.head }));
  expect(outcomeLines("demo", target(r), home, NOW, 30)).toContain("reverted 0 of 1 merged (0%)");
  git(r, ["revert", "--no-edit", "-m", "1", m.merge]);
  const lines = outcomeLines("demo", target(r), home, NOW, 30);
  expect(lines.some((l) => l.startsWith("reverted 1 of 1 merged"))).toBe(true);
  expect(lines).toContain("reverted 1 of 1 merged (100%)");
});

test("revert: only the reverted Task counts, others and a hand-written fix do not", () => {
  const r = repo();
  const a = mergedBranch(r, "alpha");
  const b = mergedBranch(r, "beta");
  // a hand-written fix commit that mentions the merge but is not a git revert
  writeFileSync(join(r, "alpha.txt"), "fixed");
  git(r, ["commit", "-q", "-am", `fix: undo alpha (${a.merge})`]);
  const home = tmp();
  seed(home, rec({ merged: true, head: a.head }), rec({ merged: true, head: b.head }));
  expect(outcomeLines("demo", target(r), home, NOW, 30)).toContain("reverted 0 of 2 merged (0%)");
  git(r, ["revert", "--no-edit", "-m", "1", b.merge]);
  expect(outcomeLines("demo", target(r), home, NOW, 30)).toContain("reverted 1 of 2 merged (50%)");
});

test("revert: a fast-forwarded head reverted directly counts; a Task that did not merge never does", () => {
  const r = repo();
  writeFileSync(join(r, "b.txt"), "b");
  git(r, ["add", "."]);
  git(r, ["commit", "-q", "-m", "direct"]);
  const head = git(r, ["rev-parse", "HEAD"]);
  git(r, ["revert", "--no-edit", head]);
  const home = tmp();
  seed(home, rec({ merged: true, head }), rec({ state: "ship", mergeHeld: "touches package.json", head, states: ["intake", "ship"] }));
  const lines = outcomeLines("demo", target(r), home, NOW, 30);
  expect(lines).toContain("reverted 1 of 1 merged (100%)");
});

test("revert: only the Target's base branch is read", () => {
  const r = repo();
  const m = mergedBranch(r, "feat");
  git(r, ["checkout", "-q", "-b", "other"]);
  git(r, ["revert", "--no-edit", "-m", "1", m.merge]);
  git(r, ["checkout", "-q", "main"]);
  mkdirSync(join(r, "sub"), { recursive: true });
  const home = tmp();
  seed(home, rec({ merged: true, head: m.head }));
  expect(outcomeLines("demo", target(r), home, NOW, 30)).toContain("reverted 0 of 1 merged (0%)");
});
