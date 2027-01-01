// Sealed tests for per-stage model and plugins in the Target file: `stages.seal`, `stages.build`, `stages.review`.
// Not covered: how the stages reach the agent calls (see stages-run.sealed.test.ts), other agents than Claude Code,
// stage names beyond these three, and the wording of the error messages.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { Target } from "./config.ts";

const dir = () => mkdtempSync(join(tmpdir(), "lightsout-stage-"));
const path = dir();
const pluginA = dir();
const pluginB = dir();
const parse = (extra: object) => Target.safeParse({ path, ...extra });

test("a Target gives each stage its own model and plugins, all optional", () => {
  const r = parse({ model: "claude-opus-5-6", plugins: [pluginA], stages: { seal: { model: "claude-haiku-5-5" }, build: { plugins: [pluginA, pluginB] }, review: { model: "claude-fable-5-2", plugins: [pluginB] } } });
  expect(r.success).toBe(true);
  if (!r.success) return;
  const stages = (r.data as unknown as { stages: Record<string, { model?: string; plugins?: string[] }> }).stages;
  expect(stages.seal).toEqual({ model: "claude-haiku-5-5" });
  expect(stages.build).toEqual({ plugins: [pluginA, pluginB] });
  expect(stages.review).toEqual({ model: "claude-fable-5-2", plugins: [pluginB] });
});

test("a stage may be left out or empty, and the Target's own model and plugins stay as they were", () => {
  const r = parse({ model: "m-top", plugins: [pluginA], stages: { review: {} } });
  expect(r.success).toBe(true);
  if (!r.success) return;
  expect(r.data.model).toBe("m-top");
  expect(r.data.plugins).toEqual([pluginA]);
  const stages = (r.data as unknown as { stages?: { seal?: unknown; build?: unknown } }).stages;
  expect(stages?.seal).toBeUndefined();
  expect(stages?.build).toBeUndefined();
});

test("a stage plugin folder must exist and be absolute, like the Target's own", () => {
  const missing = join(dir(), "nope");
  const r = parse({ stages: { review: { plugins: [missing] } } });
  expect(r.success).toBe(false);
  if (!r.success) expect(JSON.stringify(r.error.issues)).toContain("plugin folder not found");
  expect(parse({ stages: { build: { plugins: ["relative/plugin"] } } }).success).toBe(false);
});

test("a stage model must be a string", () => {
  expect(parse({ stages: { seal: { model: 7 } } }).success).toBe(false);
  expect(parse({ stages: { seal: { model: "ok" } } }).success).toBe(true);
});

test("clean control: a Target without stages loads as before, with the default model and no plugins", () => {
  const r = parse({});
  expect(r.success).toBe(true);
  if (!r.success) return;
  expect(r.data.model).toBe("claude-sonnet-5-5");
  expect(r.data.plugins).toEqual([]);
  expect((r.data as unknown as { stages?: unknown }).stages).toBeUndefined();
});
