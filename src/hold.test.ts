import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import { humanOnlyFiles, mergeHoldReason, parseNameStatus } from "./hold.ts";

const M = (path: string) => ({ status: "M", path });

test("hold: dependencies in any folder", () => {
  for (const p of ["package.json", "pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lockb", "apps/web/package.json"]) expect(mergeHoldReason([M(p)])).toBe(`touches dependencies: ${p}`);
});

test("hold: CI", () => {
  for (const p of [".github/workflows/ci.yml", ".azure-pipelines/build.yml", "azure-pipelines.yml", "sub/azure-pipelines.yml"]) expect(mergeHoldReason([M(p)])).toBe(`touches CI: ${p}`);
});

test("hold: agent instructions", () => {
  for (const p of ["CLAUDE.md", "AGENTS.md", "pkg/CLAUDE.md", ".claude/settings.json"]) expect(mergeHoldReason([M(p)])).toBe(`touches agent instructions: ${p}`);
});

test("hold: removed tests only when deleted", () => {
  for (const p of ["src/a.test.ts", "src/a.spec.js", "test/a.ts", "pkg/tests/b.ts"]) expect(mergeHoldReason([{ status: "D", path: p }])).toBe(`touches removed tests: ${p}`);
  expect(mergeHoldReason([M("src/a.test.ts"), { status: "A", path: "test/new.ts" }])).toBeUndefined();
});

test("hold: test or build config in any folder", () => {
  const names = ["vitest.config.ts", "vitest.workspace.ts", "jest.config.js", "playwright.config.ts", "tsconfig.json", "tsconfig.build.json", ".mocharc.json", "pytest.ini", "conftest.py", "setup.cfg", "tox.ini", "pyproject.toml", ".eslintrc.cjs", "eslint.config.js"];
  for (const p of [...names, "apps/web/vitest.config.ts"]) expect(mergeHoldReason([M(p)])).toBe(`touches test or build config: ${p}`);
  expect(mergeHoldReason([M("src/a.ts"), M("src/a.test.ts"), M("tsconfig-notes.md")])).toBeUndefined();
});

test("hold: a clean change and no change merge", () => {
  expect(mergeHoldReason([M("src/a.ts"), { status: "A", path: "README.md" }, { status: "D", path: "src/old.ts" }])).toBeUndefined();
  expect(mergeHoldReason([])).toBeUndefined();
});

test("hold: parses name-status -z output", () => {
  expect(parseNameStatus("M\0a.ts\0D\0b.test.ts\0")).toEqual([{ status: "M", path: "a.ts" }, { status: "D", path: "b.test.ts" }]);
});

test("hold list: exact path, folder prefix and deletion match", () => {
  expect(mergeHoldReason([M("src/gate.ts")], ["src/gate.ts"])).toBe("touches safety-critical files: src/gate.ts");
  expect(mergeHoldReason([M("src/core/a.ts"), M("x.ts")], ["src/core/"])).toBe("touches safety-critical files: src/core/a.ts");
  expect(mergeHoldReason([{ status: "D", path: "src/gate.ts" }], ["src/gate.ts"])).toBe("touches safety-critical files: src/gate.ts");
});

test("hold list: outside paths, empty or missing list change nothing", () => {
  expect(mergeHoldReason([M("src/other.ts"), M("src/gates.ts")], ["src/gate.ts", "lib/"])).toBeUndefined();
  expect(mergeHoldReason([M("src/gate.ts")], [])).toBeUndefined();
  expect(mergeHoldReason([M("src/gate.ts")])).toBeUndefined();
});

test("parseNameStatus: rename and copy entries carry two paths", () => {
  const out = "M\0a.ts\0D\0b.ts\0A\0c.ts\0R100\0old.ts\0new.ts\0C075\0src.ts\0copy.ts\0M\0z.ts\0";
  expect(parseNameStatus(out)).toEqual([
    { status: "M", path: "a.ts" }, { status: "D", path: "b.ts" }, { status: "A", path: "c.ts" },
    { status: "R100", from: "old.ts", path: "new.ts" }, { status: "C075", from: "src.ts", path: "copy.ts" }, { status: "M", path: "z.ts" },
  ]);
});

test("hold: a renamed test is not a removed test; other reasons match either path", () => {
  expect(mergeHoldReason([{ status: "R100", from: "test/a.test.ts", path: "test/sub/a.test.ts" }])).toBeUndefined();
  expect(mergeHoldReason([{ status: "R100", from: "CLAUDE.md", path: "docs/old.md" }])).toBe("touches agent instructions: docs/old.md");
  expect(mergeHoldReason([{ status: "R090", from: "src/gate/x.ts", path: "src/x.ts" }], ["src/gate/"])).toBe("touches safety-critical files: src/x.ts");
  expect(humanOnlyFiles([{ status: "R100", from: "CLAUDE.md", path: "docs/old.md" }])).toEqual(["docs/old.md"]);
});

test("hold: real git repo, renames are detected", () => {
  const repo = mkdtempSync(join(tmpdir(), "hold-rename-"));
  try {
    const g = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: repo, encoding: "utf8" });
    g("init", "-q", "-b", "main");
    mkdirSync(join(repo, "test"));
    mkdirSync(join(repo, "src/gate"), { recursive: true });
    writeFileSync(join(repo, "test/foo.test.ts"), "test('a', () => {});\n".repeat(5));
    writeFileSync(join(repo, "CLAUDE.md"), "rules\nmore rules\nand more\n");
    writeFileSync(join(repo, "src/gate/x.ts"), "export const x = 1;\nexport const y = 2;\n");
    g("add", "-A"); g("commit", "-q", "-m", "base");
    const files = (setup: () => void, hold: string[] = []) => {
      setup(); g("add", "-A"); g("commit", "-q", "-m", "c");
      const f = parseNameStatus(g("diff", "--name-status", "-z", "HEAD~1", "HEAD"));
      return { f, reason: mergeHoldReason(f, hold) };
    };
    mkdirSync(join(repo, "test/sub"));
    expect(files(() => g("mv", "test/foo.test.ts", "test/sub/foo.test.ts")).reason).toBeUndefined();
    expect(files(() => g("rm", "-q", "test/sub/foo.test.ts")).reason).toBe("touches removed tests: test/sub/foo.test.ts");
    mkdirSync(join(repo, "docs"));
    const c = files(() => g("mv", "CLAUDE.md", "docs/old-claude.md"));
    expect(c.reason).toBe("touches agent instructions: docs/old-claude.md");
    expect(humanOnlyFiles(c.f)).toEqual(["docs/old-claude.md"]);
    expect(files(() => g("mv", "src/gate/x.ts", "src/x.ts"), ["src/gate/"]).reason).toBe("touches safety-critical files: src/x.ts");
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test("hold: dependency files of other ecosystems", () => {
  const names = ["requirements.txt", "requirements-dev.txt", "uv.lock", "poetry.lock", "Pipfile", "go.mod", "go.sum", "Cargo.toml", "Cargo.lock", "pom.xml", "build.gradle.kts", "App.csproj", "Gemfile", "Gemfile.lock", "composer.json"];
  for (const p of [...names, "svc/api/go.mod"]) expect(mergeHoldReason([M(p)])).toBe(`touches dependencies: ${p}`);
});
