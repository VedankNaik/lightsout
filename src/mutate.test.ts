import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { editsOnLine, isCommentLine, isTestPath, mutationRun, mutationSection, parseChangedLines, pickCandidates, type Candidate } from "./mutate.ts";

const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8" });

describe("editsOnLine", () => {
  it("lists the allowed edits left to right", () => {
    expect(editsOnLine("if (a === 3 && b <= c) return true;").map((e) => `${e.from}>${e.to}`)).toEqual(["===>!==", "3>3 + 1", "&&>||", "<=>>", "true>false"]);
  });
  it("leaves arrows, decimals and words alone", () => {
    expect(editsOnLine("const f = (x) => x.y1 + 1.5 + v2")).toEqual([]);
  });
});

describe("helpers", () => {
  it("skips tests and comments", () => {
    expect(isTestPath("src/a.test.ts")).toBe(true);
    expect(isTestPath("test/x.ts")).toBe(true);
    expect(isTestPath("src/a.ts")).toBe(false);
    expect(isCommentLine("  // x")).toBe(true);
    expect(isCommentLine(" * x")).toBe(true);
    expect(isCommentLine("a // x")).toBe(false);
  });
  it("reads added lines from a -U0 diff", () => {
    const d = "+++ b/a.ts\n@@ -1,2 +1,3 @@\n+x\n@@ -9 +10 @@\n+y\n+++ /dev/null\n";
    expect([...parseChangedLines(d)]).toEqual([["a.ts", [1, 2, 3, 10]]]);
  });
  it("spreads round-robin across files up to the cap", () => {
    const c = (file: string, line: number): Candidate => ({ file, line, from: "a", to: "b", col: 0 });
    const m = new Map([["b.ts", [c("b.ts", 1), c("b.ts", 2)]], ["a.ts", [c("a.ts", 1), c("a.ts", 2)]]]);
    expect(pickCandidates(m, 3).map((x) => `${x.file}:${x.line}`)).toEqual(["a.ts:1", "b.ts:1", "a.ts:2"]);
  });
});

describe("mutationSection", () => {
  it("reports counts, survivors and the cut", () => {
    const s = mutationSection({ planted: 2, caught: 1, survived: [{ file: "a.ts", line: 4, from: "<=", to: ">" }], cutShort: true });
    expect(s).toContain("caught 1 of 2 planted bugs");
    expect(s).toContain("`a.ts:4`, `<=` → `>`");
    expect(s).toContain("changes nothing");
    expect(s).toContain("cut short");
  });
  it("says so when nothing was found", () => {
    expect(mutationSection({ planted: 0, caught: 0, survived: [], cutShort: false })).toContain("No candidate line");
  });
});

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "mut-test-"));
  g(dir, "init", "-q", "-b", "main");
  g(dir, "config", "user.email", "t@t");
  g(dir, "config", "user.name", "t");
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src", "a.js"), "exports.f = (n) => n <= 4;\n");
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "base");
  const base = g(dir, "rev-parse", "HEAD").trim();
  writeFileSync(join(dir, "src", "a.js"), "// header\nexports.f = (n) => n <= 5;\nexports.g = () => true;\n");
  writeFileSync(join(dir, "src", "a.strict.js"), "const a = require('./a.js'); if (a.f(6)) process.exit(1);\n");
  writeFileSync(join(dir, "src", "weak.always.js"), "process.exit(0);\n");
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "work");
  return { dir, base };
}

describe("mutationRun", () => {
  it("catches a flipped comparison, reports survivors and leaves the worktree alone", () => {
    const { dir, base } = repo();
    try {
      const before = readFileSync(join(dir, "src", "a.js"), "utf8");
      const strong = mutationRun({ worktree: dir, base, setup: [], sealedCommand: "node src/a.strict.js", sealedPaths: ["src/a.strict.js", "src/weak.always.js"], cap: 10 })!;
      expect(strong).toMatchObject({ planted: 3, caught: 2, cutShort: false });
      expect(strong.survived).toEqual([{ file: "src/a.js", line: 3, from: "true", to: "false" }]);
      const weak = mutationRun({ worktree: dir, base, setup: [], sealedCommand: "node src/weak.always.js", sealedPaths: ["src/a.strict.js", "src/weak.always.js"], cap: 2 })!;
      expect(weak).toMatchObject({ planted: 2, caught: 0, cutShort: false });
      expect(weak.survived).toHaveLength(2);
      expect(readFileSync(join(dir, "src", "a.js"), "utf8")).toBe(before);
      expect(g(dir, "status", "--porcelain")).toBe("");
      expect(g(dir, "worktree", "list").trim().split("\n")).toHaveLength(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("cuts short when the time is up", () => {
    const { dir, base } = repo();
    try {
      const r = mutationRun({ worktree: dir, base, setup: [], sealedCommand: "node src/weak.always.js", sealedPaths: [], cap: 5, timeLimitMs: -1 })!;
      expect(r).toMatchObject({ planted: 0, cutShort: true });
      expect(existsSync(dir)).toBe(true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("still returns the result when the temporary folder cannot be removed", () => {
    const { dir, base } = repo();
    let tried = "";
    try {
      const r = mutationRun({ worktree: dir, base, setup: [], sealedCommand: "node src/weak.always.js", sealedPaths: [], cap: 2, removeDir: (d) => { tried = d; throw new Error("EPERM"); } });
      expect(r).toMatchObject({ planted: 2, cutShort: false });
      expect(tried).toContain("lightsout-mutate-");
      rmSync(tried, { recursive: true, force: true });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
