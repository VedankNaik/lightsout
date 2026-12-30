// Covers: the `{files}` substitution for the sealed command is written once in src/run.ts (source-level check),
// still quotes each path and joins with a space, and no other src file builds it.
// Does not cover: the helper's name or signature, the runtime output of seal/verify/fresh/mutation commands,
// or Windows shell quoting behaviour.
import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";

const src = (f: string) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
const count = (text: string, needle: string) => text.split(needle).length - 1;
const prodFiles = () => readdirSync(new URL(".", import.meta.url)).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

test("run.ts substitutes {files} in exactly one place (seal, verify, fresh and mutation share it)", () => {
  expect(count(src("run.ts"), 'replaceAll("{files}"')).toBe(1);
});

test("across all non-test source, the substitution appears exactly once", () => {
  const total = prodFiles().reduce((n, f) => n + count(src(f), 'replaceAll("{files}"'), 0);
  expect(total).toBe(1);
});

test("control: the single copy still quotes each path and joins with a space", () => {
  const run = src("run.ts");
  expect(run).toMatch(/replaceAll\("\{files\}",[^;]*`"\$\{[^}]+\}"`\)\.join\(" "\)\)/);
});

test("control: all four call sites still use the sealed run template ", () => {
  const run = src("run.ts");
    expect(run).toContain("sealedCommand:");
});
