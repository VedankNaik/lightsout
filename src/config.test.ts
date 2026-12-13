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

test("privateCheck: absent by default; a program outside the path loads; one inside the path fails", () => {
  const root = mkdtempSync(join(tmpdir(), "lightsout-target-"));
  expect(Target.parse({ path: root }).privateCheck).toBeUndefined();
  expect(Target.safeParse({ path: root, privateCheck: `node ${join(dir, "check.js")} --strict` }).success).toBe(true);
  for (const c of ["node check.js", "node ./check.mjs", "python tools/check.py", `node "${join(root, "x.mjs")}"`]) expect(Target.safeParse({ path: root, privateCheck: c }).success).toBe(false);
  expect(Target.safeParse({ path: root, privateCheck: `node "${join(root, "checks", "x.mjs")}"`, hold: ["checks/"] }).success).toBe(true);
  expect(Target.safeParse({ path: root, privateCheck: `node "${join(root, "checks", "x.mjs")}"` }).success).toBe(false);
  expect(Target.safeParse({ path: root, privateCheck: `"${join(dir, "check.sh")}" --x` }).success).toBe(true);
  expect(Target.safeParse({ path: root, privateCheck: `${join(root, "tools", "check.sh")} --x` }).success).toBe(false);
  expect(Target.safeParse({ path: root, privateCheck: `"${join(root, "check.sh")}"` }).success).toBe(false);
  expect(Target.safeParse({ path: root, privateCheck: "./tools/check.sh" }).success).toBe(false);
});
