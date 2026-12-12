import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { Target } from "./config.ts";

const dir = mkdtempSync(join(tmpdir(), "lightsout-plugin-"));

test("plugins default to none", () => {
  expect(Target.parse({ path: "/r" }).plugins).toEqual([]);
});

test("a plugin must be an existing absolute folder", () => {
  expect(Target.parse({ path: "/r", plugins: [dir] }).plugins).toEqual([dir]);
  expect(Target.safeParse({ path: "/r", plugins: [join(dir, "gone")] }).success).toBe(false);
  expect(Target.safeParse({ path: "/r", plugins: ["relative/plugin"] }).success).toBe(false);
});
