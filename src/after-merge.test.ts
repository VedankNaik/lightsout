import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { pausePickup, pickupPausedReason, resumePickup, runAfterMerge } from "./after-merge.ts";
import type { Target } from "./config.ts";
import { settleMerge, type Deps } from "./run.ts";
import type { TaskRecord } from "./task.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));

test("runAfterMerge passes the merge commit and PR link in the environment", () => {
  const out = join(tmp(), "env.txt");
  const cmd = `node -e "require('fs').writeFileSync(process.argv[1], process.env.LIGHTSOUT_MERGE_COMMIT + ' ' + process.env.LIGHTSOUT_PR_URL)" "${out.replace(/\\/g, "/")}"`;
  expect(runAfterMerge(cmd, tmp(), "https://x/pull/1", "abc123").ok).toBe(true);
  expect(readFileSync(out, "utf8")).toBe("abc123 https://x/pull/1");
});

test("runAfterMerge reports a failing command with its output", () => {
  const r = runAfterMerge(`node -e "console.error('boom'); process.exit(3)"`, tmp(), "u", undefined);
  expect(r.ok).toBe(false);
  expect(r.detail).toMatch(/exit 3.*boom/s);
});

test("pause marker: set, read, lift", () => {
  const home = tmp();
  expect(pickupPausedReason(home, "t")).toBeUndefined();
  pausePickup(home, "t", "why");
  expect(pickupPausedReason(home, "t")).toBe("why");
  expect(resumePickup(home, "t")).toBe(true);
  expect(pickupPausedReason(home, "t")).toBeUndefined();
  expect(resumePickup(home, "t")).toBe(false);
});

function setup(afterMerge: string | undefined, result: { ok: boolean; at: string; detail?: string }) {
  const home = tmp();
  const calls: unknown[][] = [];
  const pings: string[] = [];
  const deps = {
    merge: () => {},
    ready: () => {},
    checks: () => ({ state: "pass" }),
    issueState: () => "CLOSED",
    mergeCommit: () => "deadbeef",
    afterMerge: (...a: unknown[]) => (calls.push(a), result),
    ping: async (_c: unknown, _s: unknown, text: string) => (pings.push(text), []),
  } as unknown as Deps;
  const target = { path: tmp(), base: "main", merge: true, hold: [], notify: [{ kind: "toast", on: ["done"] }], afterMerge } as unknown as Target;
  const rec = { target: "t", runId: "r1", task: { id: "1", title: "T", body: "", source: "text" }, state: "ship", pr: "https://x/pull/1", head: "h", history: [], mergePending: { since: new Date().toISOString() } } as unknown as TaskRecord;
  return { home, calls, pings, deps, target, rec };
}

test("a merge runs afterMerge once; success is recorded and nothing is paused", () => {
  const s = setup("check.sh", { ok: true, at: "now" });
  settleMerge(s.rec, s.target, s.home, s.deps, new Date());
  expect(s.rec.merged).toBe(true);
  expect(s.calls).toEqual([["check.sh", s.target.path, "https://x/pull/1", "deadbeef"]]);
  expect(s.rec.afterMerge?.ok).toBe(true);
  expect(pickupPausedReason(s.home, "t")).toBeUndefined();
  expect(s.pings).toEqual([]);
});

test("a failing afterMerge is recorded, pinged and pauses pickup", async () => {
  const s = setup("check.sh", { ok: false, at: "now", detail: "exit 1" });
  settleMerge(s.rec, s.target, s.home, s.deps, new Date());
  await new Promise((r) => setTimeout(r));
  expect(s.rec.merged).toBe(true);
  expect(s.rec.afterMerge).toMatchObject({ ok: false, detail: "exit 1" });
  expect(s.pings).toHaveLength(1);
  expect(s.pings[0]).toMatch(/afterMerge command failed/);
  expect(pickupPausedReason(s.home, "t")).toBeDefined();
});

test("without afterMerge nothing runs", () => {
  const s = setup(undefined, { ok: true, at: "now" });
  settleMerge(s.rec, s.target, s.home, s.deps, new Date());
  expect(s.calls).toEqual([]);
  expect(s.rec.afterMerge).toBeUndefined();
});
