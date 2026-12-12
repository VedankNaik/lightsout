import { expect, test } from "vitest";
import { mergeHoldReason, parseNameStatus } from "./hold.ts";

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
