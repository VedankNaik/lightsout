// Sealed tests for privateCheck: every non-flag word of the command line is checked, not only the first.
// Not covered: how the check runs in the fresh checkout, flag values that look like paths (e.g. `--out ./x`
// is a word by the ticket's rule and is not probed here), symlinks, and ".." tricks inside held paths.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { Target } from "./config.ts";

const root = mkdtempSync(join(tmpdir(), "lightsout-seal-target-"));
const elsewhere = mkdtempSync(join(tmpdir(), "lightsout-seal-else where-"));
const fwd = (p: string) => p.replace(/\\/g, "/");
const rootF = fwd(root);
const elseF = fwd(elsewhere);

function load(privateCheck: string, hold: string[] = []) {
  return Target.safeParse({ path: root, privateCheck, hold });
}
function failsNaming(privateCheck: string, word: string, hold: string[] = []) {
  const r = load(privateCheck, hold);
  expect(r.success, privateCheck).toBe(false);
  if (!r.success) expect(JSON.stringify(r.error.issues)).toContain(word.replace(/\\/g, "\\\\"));
}

test("a script path after the program name that is relative or inside the Target fails, naming the word", () => {
  failsNaming("node ./check.mjs", "./check.mjs");
  failsNaming("node check.mjs", "check.mjs");
  failsNaming("python tools/check.py", "tools/check.py");
  failsNaming(`node "${rootF}/x.mjs"`, `${rootF}/x.mjs`);
  failsNaming(`node --strict ${rootF}/deep/x.mjs --flag`, `${rootF}/deep/x.mjs`);
});

test("a held path inside the Target loads; the same path without a hold entry fails", () => {
  const cmd = `node "${rootF}/checks/x.mjs"`;
  expect(load(cmd, ["checks/"]).success).toBe(true);
  expect(load(cmd, []).success).toBe(false);
  expect(load(cmd, ["other/"]).success).toBe(false);
  expect(load(`node "${rootF}/checks/x.mjs"`, ["checks/x.mjs"]).success).toBe(true);
  // a hold entry for a sibling file is not a match
  expect(load(`node "${rootF}/checks/x.mjs"`, ["checks/y.mjs"]).success).toBe(false);
  // a folder entry does not cover a different folder sharing a prefix
  expect(load(`node "${rootF}/checks-extra/x.mjs"`, ["checks/"]).success).toBe(false);
});

test("absolute paths outside the Target load, including quoted ones with spaces and a flag after", () => {
  expect(load(`node "${elseF}/check.mjs" --strict`).success).toBe(true);
  expect(load(`node "${elseF}/check.mjs"`).success).toBe(true);
  expect(load(`"${elseF}/x/check.exe" --flag`).success).toBe(true);
  expect(load(`node "${elseF}/a.mjs" "${rootF}/b.mjs"`).success).toBe(false);
});

test("clean controls: bare program names and flags only still load", () => {
  expect(load("node --version").success).toBe(true);
  expect(load("lightsout-check").success).toBe(true);
});
