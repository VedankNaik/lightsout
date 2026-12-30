// Covers: the sealed commit message is defined once in src (run.ts), exported, and imported by bench.ts;
// the "reset off the sealed commit" line exists once in run.ts (source-level checks).
// Does not cover: the helper's name or signature, runtime behaviour of verify/ship/bench --init,
// or the contents of test files.
import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";

const src = (f: string) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
const count = (text: string, needle: string) => text.split(needle).length - 1;
const prodFiles = () => readdirSync(new URL(".", import.meta.url)).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
const MSG = "Add sealed acceptance tests";

test("the message string appears exactly once across non-test src", () => {
  const total = prodFiles().reduce((n, f) => n + count(src(f), MSG), 0);
  expect(total).toBe(1);
});

test("bench.ts no longer holds its own copy of the message", () => {
  expect(src("bench.ts")).not.toContain(MSG);
  expect(src("bench.ts")).not.toContain("SEALED_COMMIT_MESSAGE");
});

test("run.ts exports SEALED_COMMIT and bench.ts imports it from run.ts", () => {
  expect(src("run.ts")).toMatch(/export const SEALED_COMMIT\b/);
  expect(src("bench.ts")).toMatch(/import\s*\{[^}]*\bSEALED_COMMIT\b[^}]*\}\s*from\s*"\.\/run(\.ts)?"/);
});

test("the hard reset of HEAD~1 is written once in run.ts", () => {
  expect(count(src("run.ts"), '"reset", "-q", "--hard", "HEAD~1"')).toBe(1);
});

test("control: run.ts still commits the sealed tests with SEALED_COMMIT", () => {
  expect(src("run.ts")).toMatch(/"commit", "-q", "-m", SEALED_COMMIT/);
});

test("control: bench.ts still compares commit subjects in baseOf", () => {
  expect(src("bench.ts")).toMatch(/"log", "-1", "--format=%s", c\]\) === /);
});
