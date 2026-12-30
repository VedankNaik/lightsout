import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isNonCodePath, mutationRun } from "./mutate.ts";

const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8" });

function run(base: Record<string, string>, work: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "mut-noncode-"));
  g(dir, "init", "-q");
  g(dir, "config", "user.email", "t@t");
  g(dir, "config", "user.name", "t");
  g(dir, "config", "core.autocrlf", "false");
  mkdirSync(join(dir, "src"));
  const put = (f: Record<string, string>) => { for (const [k, v] of Object.entries(f)) writeFileSync(join(dir, k), v); };
  put(base);
  g(dir, "add", "-A"); g(dir, "commit", "-q", "-m", "base");
  const b = g(dir, "rev-parse", "HEAD").trim();
  put(work);
  g(dir, "add", "-A"); g(dir, "commit", "-q", "-m", "work");
  return mutationRun({ worktree: dir, base: b, setup: [], sealedCommand: "node -e 0", sealedPaths: [], cap: 10 });
}

describe("mutationRun skips non-code and line-ending-only changes", () => {
  it("recognises documentation and data files, not source", () => {
    for (const f of ["README.md", "a.txt", "package.json", "x/c.yml", "d.yaml", "pnpm-lock.yaml", "Cargo.lock"]) expect(isNonCodePath(f)).toBe(true);
    for (const f of ["src/a.ts", "a.py", "b.rs", "c.go"]) expect(isNonCodePath(f)).toBe(false);
  });
  it("plants nothing in documentation or data files", () => {
    const r = run({ "README.md": "x\n" }, { "README.md": "a < b\n", "d.json": '{"a": 1}\n', "src/a.ts": "const x = 1;\n" });
    expect(r?.survived.every((s) => s.file === "src/a.ts")).toBe(true);
    expect(r?.survived.length).toBe(1);
  });
  it("plants nothing in a line whose only change is its line ending", () => {
    const r = run({ "src/a.ts": "const a = x < 1;\r\nconst b = true;\r\n" }, { "src/a.ts": "const a = x < 1;\nconst b = true;\n" });
    expect(r?.planted).toBe(0);
  });
  it("still plants in a really changed line of a CRLF file", () => {
    const r = run({ "src/a.ts": "const a = x < 1;\r\nconst b = 2;\r\n" }, { "src/a.ts": "const a = x < 1;\r\nconst b = true;\r\n" });
    expect(r?.survived.map((s) => s.line)).toEqual([2]);
  });
});
