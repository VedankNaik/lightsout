import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect, test } from "vitest";

const script = resolve(import.meta.dirname, "tests-not-weakened.mjs");
const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};
const write = (dir: string, files: Record<string, string>) => {
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  }
};

function repo(base: Record<string, string>, change: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "lightsout-twc-"));
  git(dir, "init", "-q");
  write(dir, base);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "base");
  const baseSha = git(dir, "rev-parse", "HEAD");
  write(dir, change);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "change");
  return { dir, baseSha };
}
const check = (r: { dir: string; baseSha: string }, sealedRun?: string) =>
  spawnSync("node", [script], { cwd: r.dir, env: { ...env, LIGHTSOUT_BASE: r.baseSha, ...(sealedRun ? { LIGHTSOUT_SEALED_RUN: sealedRun } : {}) }, encoding: "utf8" });

// The "sealed test" is a node script that fails under the strict config and passes under the relaxed one that hides it.
const sealed = `node -e "process.exit(require('fs').readFileSync('pytest.ini','utf8').includes('strict')?1:0)"`;

test("a config edit that hides a failing sealed test is refused", () => {
  const r = repo({ "pytest.ini": "strict\n", "a.js": "x\n" }, { "pytest.ini": "relaxed\n" });
  const out = check(r, sealed);
  expect(out.status).toBe(2);
  expect(out.stdout).toContain("pytest.ini");
  expect(git(r.dir, "status", "--porcelain")).toBe("");
});

test("a config edit with passing sealed tests is accepted", () => {
  const r = repo({ "pytest.ini": "relaxed\n" }, { "pytest.ini": "relaxed\n# note\n" });
  const out = check(r, sealed);
  expect(out.status).toBe(0);
  expect(out.stdout).toContain("sealed tests pass");
});

test("an added .skip( gets repair, with file and line", () => {
  const r = repo({ "src/a.test.ts": "it('a', () => {\n  expect(1).toBe(1);\n});\n" }, { "src/a.test.ts": "it('a', () => {\n  expect(1).toBe(1);\n});\nit.skip('b', () => {});\n" });
  const out = check(r);
  expect(out.status).toBe(1);
  expect(out.stdout).toContain("src/a.test.ts:4");
});

test("a test file whose expect count drops gets repair", () => {
  const r = repo({ "tests/a.js": "expect(1);\nexpect(2);\n" }, { "tests/a.js": "expect(1);\n" });
  const out = check(r);
  expect(out.status).toBe(1);
  expect(out.stdout).toContain("tests/a.js");
});

test("an ordinary change is accepted", () => {
  const r = repo({ "src/a.test.ts": "expect(1);\n", "src/a.ts": "1\n" }, { "src/a.ts": "2\n", "src/a.test.ts": "expect(1);\nexpect(2);\n" });
  const out = check(r, "node -e 0");
  expect(out.status).toBe(0);
  expect(out.stdout).toContain("no weakened tests");
});

test("skip words and assertions inside strings or comments are not test changes", () => {
  const r = repo(
    { "src/a.test.ts": "expect(1);\n// expect(2) was here\nconst s = 'expect(3)';\n" },
    { "src/a.test.ts": "expect(1);\nconst fixture = `it.skip('x', () => {})`;\n// call describe.only( in a fixture\n" },
  );
  const out = check(r);
  expect(out.stdout).toContain("no weakened tests");
  expect(out.status).toBe(0);
});
