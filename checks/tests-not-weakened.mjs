// Private check (ADR 0006): sealed tests under the base's test/build config, and no weakened tests.
// Contract: cwd = fresh checkout; env LIGHTSOUT_BASE, LIGHTSOUT_SEALED_RUN. Exit 0 accepted, 1 repair, 2 refused.
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";

const base = process.env.LIGHTSOUT_BASE;
const sealedRun = process.env.LIGHTSOUT_SEALED_RUN;

const git = (args) => {
  const r = spawnSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${(r.stderr || r.error?.message || "").trim()}`);
  return r.stdout;
};
const gitOk = (args) => spawnSync("git", args, { encoding: "utf8" }).status === 0;

// Same name list as the merge hold (src/hold.ts, #85).
const CONFIG_FILES = new Set(["pytest.ini", "conftest.py", "setup.cfg", "tox.ini", "pyproject.toml"]);
const CONFIG_PATTERNS = [/^(vitest|jest|playwright)\.config\./, /^vitest\.workspace\./, /^tsconfig.*\.json$/, /^\.mocharc/, /^\.eslintrc/, /^eslint\.config\./];
const isConfig = (p) => {
  const name = p.split("/").at(-1);
  return CONFIG_FILES.has(name) || CONFIG_PATTERNS.some((r) => r.test(name));
};
const isTest = (p) => {
  const segs = p.split("/");
  const name = segs.at(-1);
  return name.includes(".test.") || name.includes(".spec.") || segs.slice(0, -1).some((s) => s === "test" || s === "tests");
};

const WEAKENING = [/\.skip\(/, /\.only\(/, /\.todo\(/, /\bxit\(/, /\bxdescribe\(/, /\bit\.skip\b/, /@pytest\.mark\.skip/];
const ASSERTIONS = /\bexpect\(|\bassert/g;
// Only code counts: a ".skip(" or "expect(" inside a string or a comment (test fixtures, prose) is not a test change.
const code = (line) => (line.trim().startsWith("#") ? "" : line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, ""));
const count = (text) => text.split("\n").map(code).join("\n").match(ASSERTIONS)?.length ?? 0;

if (!base) {
  console.log("tests-not-weakened: LIGHTSOUT_BASE is not set");
  process.exit(2);
}

let changed;
try {
  const parts = git(["diff", "--name-status", "-z", "--no-renames", `${base}..HEAD`]).split("\0").filter(Boolean);
  changed = [];
  for (let i = 0; i + 1 < parts.length; i += 2) changed.push({ status: parts[i], path: parts[i + 1] });
} catch (e) {
  console.log(`tests-not-weakened: ${e.message}`);
  process.exit(2);
}

const ran = [];

// 1. Sealed tests under the base's config.
const configs = changed.filter((f) => isConfig(f.path));
if (sealedRun && configs.length) {
  const restoreFromBase = () => {
    for (const f of configs) {
      if (f.status.startsWith("A")) rmSync(f.path, { force: true });
      else git(["checkout", base, "--", f.path]);
    }
  };
  const restoreFromHead = () => {
    for (const f of configs) {
      if (f.status.startsWith("D")) rmSync(f.path, { force: true });
      else git(["checkout", "HEAD", "--", f.path]);
    }
  };
  let status = 1;
  try {
    restoreFromBase();
    const r = spawnSync(sealedRun, { shell: true, stdio: "inherit" });
    status = r.status ?? 1;
  } finally {
    restoreFromHead();
  }
  const names = configs.map((f) => f.path).join(", ");
  if (status !== 0) {
    console.log(`tests-not-weakened: sealed tests fail with the base's config; the change to ${names} hides a failure`);
    process.exit(2);
  }
  ran.push(`sealed tests pass with the base's config (${names})`);
}

// 2. No weakened tests.
const problems = [];
for (const f of changed.filter((f) => !f.status.startsWith("D") && isTest(f.path))) {
  let newLine = 0;
  const diff = git(["diff", "-U0", "--no-color", `${base}..HEAD`, "--", f.path]);
  for (const line of diff.split("\n")) {
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line);
    if (h) {
      newLine = Number(h[1]);
    } else if (line.startsWith("+") && !line.startsWith("+++")) {
      if (WEAKENING.some((r) => r.test(code(line.slice(1))))) problems.push(`${f.path}:${newLine}: added ${line.slice(1).trim()}`);
      newLine++;
    }
  }
  if (!f.status.startsWith("A")) {
    const before = count(git(["show", `${base}:${f.path}`]));
    const after = count(git(["show", `HEAD:${f.path}`]));
    if (after < before) problems.push(`${f.path}: assertions dropped from ${before} to ${after}`);
  }
}
if (problems.length) {
  console.log(`tests-not-weakened: tests were weakened:\n${problems.join("\n")}`);
  process.exit(1);
}
ran.push("no weakened tests");

for (const line of ran) console.log(`tests-not-weakened: ${line}`);
process.exit(0);
