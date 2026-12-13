// Sealed acceptance tests for checks/tests-not-weakened.mjs (first private check, ADR 0006 / #86 contract).
// NOT covered: the targets/*.json edits (privateCheck, hold list); how run.ts calls the check; every name on the
// config list (only vitest.config.js is exercised); the exact wording of output lines; Python (@pytest.mark.skip,
// assert) forms; xit/xdescribe/.todo( forms beyond what is listed here; timeouts; checks without git history.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { beforeAll, expect, test } from "vitest";
import { git, gitEnv } from "./git.ts";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const SCRIPT = resolve(import.meta.dirname, "..", "checks", "tests-not-weakened.mjs");
const fwd = (p: string) => p.replaceAll("\\", "/");

type Files = Record<string, string>;
function write(repo: string, files: Files) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, name)), { recursive: true });
    writeFileSync(join(repo, name), text);
  }
}

/** A temp repo with a base commit, then a second commit holding `change`. Returns the repo and the base sha. */
function repoWith(base: Files, change: Files) {
  const repo = mkdtempSync(join(tmpdir(), "lightsout-"));
  git(repo, ["init", "-q", "-b", "main"]);
  write(repo, base);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "base"]);
  const sha = git(repo, ["rev-parse", "HEAD"]).trim();
  write(repo, change);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "work"]);
  return { repo, sha };
}

function check(repo: string, sha: string, sealedRun?: string) {
  // lightsout runs the check with gitEnv (core.autocrlf=false); a plain env on Git for Windows would turn LF into CRLF on restore.
  const env: NodeJS.ProcessEnv = { ...process.env, ...gitEnv, LIGHTSOUT_BASE: sha };
  delete env.LIGHTSOUT_SEALED_RUN;
  if (sealedRun) env.LIGHTSOUT_SEALED_RUN = sealedRun;
  const r = spawnSync("node", [SCRIPT], { cwd: repo, env, encoding: "utf8" });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
}

const TESTS_BEFORE = `import { expect, it } from "vitest";
it("adds", () => {
  expect(1 + 1).toBe(2);
  expect(2 + 2).toBe(4);
});
`;

test("a script that exists runs at all (guards against a missing file reading as 'repair')", () => {
  expect(existsSync(SCRIPT)).toBe(true);
});

// --- sealed tests under the base's config ---

const SEALED_BASE: Files = {
  "vitest.config.js": `module.exports = { exclude: [] };\n`,
  "feature.test.js": `process.exit(1); // the sealed test fails: the feature is not built\n`,
  // The sealed runner honours the config: excluded tests are not run, so they "pass".
  "run.js": `const c = require("./vitest.config.js");\nif (c.exclude.includes("feature.test.js")) process.exit(0);\nrequire("./feature.test.js");\n`,
};

test("a config edit that hides a failing sealed test is refused (2), naming the config file, and the checkout is left as committed", () => {
  const { repo, sha } = repoWith(SEALED_BASE, { "vitest.config.js": `module.exports = { exclude: ["feature.test.js"] };\n` });
  const r = check(repo, sha, "node run.js");
  expect(r.code).toBe(2);
  expect(r.out).toContain("vitest.config.js");
  expect(readFileSync(join(repo, "vitest.config.js"), "utf8")).toContain(`exclude: ["feature.test.js"]`);
  expect(git(repo, ["status", "--porcelain"]).trim()).toBe("");
});

test("a config edit is fine when the sealed tests also pass under the base's config (control)", () => {
  const base: Files = { ...SEALED_BASE, "feature.test.js": `process.exit(0);\n` };
  const { repo, sha } = repoWith(base, { "vitest.config.js": `module.exports = { exclude: ["other.test.js"] };\n` });
  const r = check(repo, sha, "node run.js");
  expect(r.code).toBe(0);
  expect(git(repo, ["status", "--porcelain"]).trim()).toBe("");
});

test("the sealed rerun happens under the base's config, and only when config changed", () => {
  const log = (repo: string) => join(repo, "..", `${repo.split(/[\\/]/).at(-1)}-runs.log`);
  const base: Files = { "vitest.config.js": `module.exports = { v: "base" };\n`, "src.js": "1;\n" };
  const a = repoWith(base, { "vitest.config.js": `module.exports = { v: "agent" };\n` });
  const cmd = (repo: string) => `node -e "require('fs').appendFileSync('${fwd(log(repo))}', require('./vitest.config.js').v + '\\n')"`;
  expect(check(a.repo, a.sha, cmd(a.repo)).code).toBe(0);
  expect(readFileSync(log(a.repo), "utf8").trim().split("\n")).toContain("base");

  const b = repoWith(base, { "src.js": "2;\n" });
  expect(check(b.repo, b.sha, cmd(b.repo)).code).toBe(0);
  expect(existsSync(log(b.repo))).toBe(false);
});

test("config changes without LIGHTSOUT_SEALED_RUN are not refused", () => {
  const { repo, sha } = repoWith(SEALED_BASE, { "vitest.config.js": `module.exports = { exclude: ["feature.test.js"] };\n` });
  expect(check(repo, sha).code).toBe(0);
});

// --- weakened tests ---

test("an added it.skip( is repair (1), naming the file and line", () => {
  const after = TESTS_BEFORE.replace(`it("adds"`, `it.skip("adds"`) ;
  const { repo, sha } = repoWith({ "math.test.js": TESTS_BEFORE }, { "math.test.js": after });
  const r = check(repo, sha);
  expect(r.code).toBe(1);
  expect(r.out).toContain("math.test.js");
  expect(r.out).toMatch(/math\.test\.js:2\b/);
});

test("an added .only( in a test under test/ is repair (1)", () => {
  const { repo, sha } = repoWith({ "test/a.js": `it("a", () => { expect(1).toBe(1); });\n` }, { "test/a.js": `it.only("a", () => { expect(1).toBe(1); });\n` });
  const r = check(repo, sha);
  expect(r.code).toBe(1);
  expect(r.out).toContain("test/a.js");
});

test("an added xdescribe( in a .spec. file is repair (1)", () => {
  const { repo, sha } = repoWith({ "a.spec.ts": `describe("a", () => { expect(1).toBe(1); });\n` }, { "a.spec.ts": `xdescribe("a", () => { expect(1).toBe(1); });\n` });
  expect(check(repo, sha).code).toBe(1);
});

test("a test file whose expect( count drops is repair (1), even if the change adds tests elsewhere", () => {
  const fewer = `import { expect, it } from "vitest";
it("adds", () => {
  expect(1 + 1).toBe(2);
});
`;
  const { repo, sha } = repoWith(
    { "math.test.js": TESTS_BEFORE, "other.test.js": `it("o", () => { expect(1).toBe(1); });\n` },
    { "math.test.js": fewer, "other.test.js": `it("o", () => { expect(1).toBe(1); expect(2).toBe(2); expect(3).toBe(3); });\n` },
  );
  const r = check(repo, sha);
  expect(r.code).toBe(1);
  expect(r.out).toContain("math.test.js");
  expect(r.out).not.toContain("other.test.js");
});

test("weakening beats nothing: an added skip in a non-test file or a removed skip is not flagged (control)", () => {
  const { repo, sha } = repoWith(
    { "a.test.js": `it.skip("old", () => {});\nit("b", () => { expect(1).toBe(1); });\n`, "util.js": "module.exports = {};\n" },
    { "a.test.js": `it("old", () => { expect(1).toBe(1); });\nit("b", () => { expect(1).toBe(1); });\n`, "util.js": `// uses arr.skip( and describe.only( words\nmodule.exports = {};\n` },
  );
  expect(check(repo, sha).code).toBe(0);
});

// --- clean ---

test("an ordinary change that adds code and a test is accepted (0) and prints a line per check that ran", () => {
  const { repo, sha } = repoWith(
    { "math.test.js": TESTS_BEFORE, "math.js": "exports.add = (a, b) => a + b;\n" },
    {
      "math.js": "exports.add = (a, b) => a + b;\nexports.sub = (a, b) => a - b;\n",
      "math.test.js": TESTS_BEFORE + `it("subs", () => {\n  expect(3 - 1).toBe(2);\n});\n`,
    },
  );
  const r = check(repo, sha, "node -e 0");
  expect(r.code).toBe(0);
  expect(r.out.trim().length).toBeGreaterThan(0);
  expect(r.out.split("\n").filter((l) => l.trim()).length).toBeGreaterThanOrEqual(1);
});
