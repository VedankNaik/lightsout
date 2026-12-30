// Covers: sync.ts exports msg (stderr first, else message, trimmed); no non-test file in src repeats the stderr-or-message expression; run.ts uses msg.
// Does not cover: the wording of each error note in run.ts, or where msg lives if moved to git.ts instead (this pins sync.ts).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import * as sync from "./sync.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sources = readdirSync(here).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
const longForm = /\.stderr\s*\|\|\s*\(?\w+(?: as \w+)?\)?\.message/;

test("msg prefers stderr and trims it", () => {
  const e = Object.assign(new Error("Command failed: git push"), { stderr: "  fatal: no remote\n" });
  expect(sync.msg(e)).toBe("fatal: no remote");
});

test("msg falls back to the trimmed message when stderr is empty or absent", () => {
  expect(sync.msg(Object.assign(new Error(" boom \n"), { stderr: "" }))).toBe("boom");
  expect(sync.msg(new Error("plain failure"))).toBe("plain failure");
});

test("no source file spells out the stderr-or-message expression except via msg", () => {
  const offenders = sources.filter((f) => longForm.test(readFileSync(join(here, f), "utf8")));
  expect(offenders).toEqual([]);
});

test("run.ts calls msg in place of the long form", () => {
  const text = readFileSync(join(here, "run.ts"), "utf8");
  expect(text.match(/\bmsg\(/g)?.length ?? 0).toBeGreaterThanOrEqual(8);
});

test("control: the other sources still exist and sync.ts keeps using msg", () => {
  expect(sources).toContain("run.ts");
  expect(readFileSync(join(here, "sync.ts"), "utf8")).toMatch(/msg\(e\)/);
});
