import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { listTasks, saveTask, unreadableRecords, type TaskRecord } from "./task.ts";

const rec = (runId: string): TaskRecord => ({ target: "t", runId, task: { id: "1", title: "x", body: "", source: "github:1" }, state: "done", branch: "b", worktree: "w", base: "main", runDir: "r", costUsd: 0, history: [{ state: "done", at: "2026-01-01T00:00:00Z" }] });

test("a corrupt record is skipped, named, and reported; others still list", () => {
  const home = mkdtempSync(join(tmpdir(), "lo-"));
  saveTask(rec("a"), home);
  saveTask(rec("c"), home);
  const bad = join(home, "tasks", "t", "b.json");
  writeFileSync(bad, '{"target": "t", "ru');
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(listTasks("t", home).map((r) => r.runId)).toEqual(["a", "c"]);
  expect(warn.mock.calls.flat().join("\n")).toContain(bad);
  expect(unreadableRecords("t", home)).toEqual([bad]);
  warn.mockRestore();
});

test("records carry a schema version; old ones without it still load", () => {
  const home = mkdtempSync(join(tmpdir(), "lo-"));
  saveTask(rec("a"), home);
  const f = join(home, "tasks", "t", "a.json");
  const raw = JSON.parse(readFileSync(f, "utf8"));
  expect(raw.schemaVersion).toBe(1);
  delete raw.schemaVersion;
  writeFileSync(f, JSON.stringify(raw));
  expect(listTasks("t", home)).toHaveLength(1);
  writeFileSync(f, JSON.stringify({ ...raw, schemaVersion: 99 }));
  expect(unreadableRecords("t", home)).toEqual([f]);
});
