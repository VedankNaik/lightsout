import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { classifyChecks, type ChecksState } from "./delivery.ts";
import { CHECKS_LIMIT_MINUTES, settleMerge, watchRound, type Deps } from "./run.ts";
import type { Target } from "./config.ts";
import { saveTask, type TaskRecord } from "./task.ts";

function setup(state: ChecksState, allowNoChecks?: boolean) {
  const home = mkdtempSync(join(tmpdir(), "lightsout-"));
  const calls = { merge: 0, ready: 0 };
  let checks = state;
  const deps = {
    merge: () => void calls.merge++,
    ready: () => void calls.ready++,
    checks: () => checks,
    post: () => undefined,
    issueState: () => "CLOSED",
  } as unknown as Deps;
  const target = { path: home, base: "main", merge: true, allowNoChecks, ask: { timeoutHours: 8 } } as unknown as Target;
  const since = new Date("2026-01-01T10:00:00Z");
  const rec = { runId: "r1", target: "t", state: "done", pr: "https://x/pr/1", head: "abc", task: { id: "1", title: "T", body: "", source: "text" }, mergePending: { since: since.toISOString() }, history: [], runDir: home, branch: "b", worktree: home, base: "main", costUsd: 0 } as unknown as TaskRecord;
  return { home, calls, deps, target, rec, since, set: (s: ChecksState) => (checks = s) };
}
const after = (d: Date, min: number) => new Date(d.getTime() + min * 60_000);

test("classifyChecks folds buckets", () => {
  expect(classifyChecks([])).toEqual({ state: "none" });
  expect(classifyChecks([{ bucket: "pass" }, { bucket: "skipping" }])).toEqual({ state: "pass" });
  expect(classifyChecks([{ bucket: "pass" }, { bucket: "pending" }])).toEqual({ state: "pending", detail: "?" });
  expect(classifyChecks([{ name: "ci", bucket: "fail" }, { bucket: "pending" }])).toEqual({ state: "fail", detail: "ci" });
});

test("passing checks merge", () => {
  const s = setup({ state: "pass" });
  settleMerge(s.rec, s.target, s.home, s.deps, s.since);
  expect(s.calls).toEqual({ merge: 1, ready: 1 });
  expect(s.rec).toMatchObject({ merged: true, mergePending: undefined, mergeError: undefined });
});

test("failing checks leave the PR open with the reason", () => {
  const s = setup({ state: "fail", detail: "build" });
  settleMerge(s.rec, s.target, s.home, s.deps, s.since);
  expect(s.calls.merge).toBe(0);
  expect(s.rec.mergeError).toContain("build");
  expect(s.rec.mergePending).toBeUndefined();
  expect(s.rec.merged).toBeUndefined();
});

test("pending checks are waited for, then merge; a timeout leaves the PR open", () => {
  const s = setup({ state: "pending" });
  settleMerge(s.rec, s.target, s.home, s.deps, after(s.since, 5));
  expect(s.rec.mergePending).toBeDefined();
  expect(s.calls.merge).toBe(0);
  s.set({ state: "pass" });
  settleMerge(s.rec, s.target, s.home, s.deps, after(s.since, 10));
  expect(s.rec.merged).toBe(true);

  const t = setup({ state: "pending" });
  settleMerge(t.rec, t.target, t.home, t.deps, after(t.since, CHECKS_LIMIT_MINUTES + 1));
  expect(t.calls.merge).toBe(0);
  expect(t.rec.mergePending).toBeUndefined();
  expect(t.rec.mergeError).toContain("pending");
});

test("no checks merge only when the Target allows it", () => {
  const no = setup({ state: "none" });
  settleMerge(no.rec, no.target, no.home, no.deps, after(no.since, 1));
  expect(no.calls.merge).toBe(0);
  expect(no.rec.mergePending).toBeDefined();
  settleMerge(no.rec, no.target, no.home, no.deps, after(no.since, CHECKS_LIMIT_MINUTES + 1));
  expect(no.rec.mergeError).toContain("allowNoChecks");

  const yes = setup({ state: "none" }, true);
  settleMerge(yes.rec, yes.target, yes.home, yes.deps, after(yes.since, 1));
  expect(yes.rec.merged).toBe(true);
});

test("unreadable checks never merge", () => {
  const s = setup({ state: "unknown", detail: "azure" });
  settleMerge(s.rec, s.target, s.home, s.deps, s.since);
  expect(s.calls.merge).toBe(0);
  expect(s.rec.mergeError).toContain("azure");
});

test("watch settles a pending merge each round and is not idle while one waits", () => {
  const s = setup({ state: "pending" });
  const rec = s.rec;
  saveTask(rec, s.home);
  const now = after(s.since, 5);
  expect(watchRound("t", s.target, s.home, s.deps, now).idle).toBe(false);
  s.set({ state: "pass" });
  const r = watchRound("t", s.target, s.home, s.deps, after(now, 5));
  expect(r.idle).toBe(false);
  expect(s.calls.merge).toBe(1);
  expect(watchRound("t", s.target, s.home, s.deps, after(now, 10)).idle).toBe(true);
});
