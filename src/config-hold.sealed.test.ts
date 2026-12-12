// Not covered: the wording after "test or build config" beyond naming the file, which reason wins when
// several kinds of file change together, files whose names only resemble a config (e.g. vitest.setup.ts),
// and the full run/deliver flow. These tests call mergeHoldReason directly.
import { expect, test } from "vitest";
import { mergeHoldReason } from "./hold.ts";

const M = (path: string) => ({ status: "M", path });

function heldFor(path: string, status = "M") {
  const reason = mergeHoldReason([{ status, path }]);
  expect(reason, path).toBeDefined();
  expect(reason, path).toContain("test or build config");
  expect(reason, path).toContain(path);
}

test("config hold: vitest.config.ts and tsconfig.json are held, naming the file", () => {
  heldFor("vitest.config.ts");
  heldFor("tsconfig.json");
});

test("config hold: every well-known test or build config is held", () => {
  for (const p of [
    "vitest.config.mts", "vitest.workspace.ts", "jest.config.js", "playwright.config.ts",
    "tsconfig.build.json", "tsconfig.base.json", ".mocharc.json", ".mocharc.yml", "pytest.ini", "conftest.py",
    "setup.cfg", "tox.ini", "pyproject.toml", ".eslintrc", ".eslintrc.cjs", "eslint.config.js", "eslint.config.mjs",
  ]) heldFor(p);
});

test("config hold: matches at any depth", () => {
  heldFor("apps/web/vitest.config.ts");
  heldFor("packages/core/tsconfig.json");
  heldFor("services/api/tests/conftest.py");
});

test("config hold: a deleted config is held too", () => {
  heldFor("vitest.config.ts", "D");
});

test("config hold: the file named is the config among ordinary changes", () => {
  const reason = mergeHoldReason([M("src/a.ts"), M("src/a.test.ts"), M("vitest.config.ts"), M("README.md")]);
  expect(reason).toContain("test or build config");
  expect(reason).toContain("vitest.config.ts");
  expect(reason).not.toContain("src/a.ts");
});

test("config hold: control, source, test and doc changes still merge", () => {
  expect(mergeHoldReason([
    M("src/probe.ts"), M("src/probe.sealed.test.ts"), { status: "A", path: "src/new.test.ts" },
    M("test/helpers.ts"), M("docs/config.md"), M("src/config.ts"), M("src/tsconfig-notes.ts"), { status: "D", path: "src/old.ts" },
  ])).toBeUndefined();
});

test("config hold: a folder named like a config does not hold files inside it", () => {
  expect(mergeHoldReason([M("tsconfig.json/readme.txt"), M("tox.ini.d/a.ts")])).toBeUndefined();
});

test("config hold: windows-style separators still match by file name", () => {
  heldFor("apps\\web\\vitest.config.ts".replaceAll("\\", "/"));
  const reason = mergeHoldReason([M("apps\\web\\tsconfig.json")]);
  expect(reason).toContain("test or build config");
  expect(reason).toContain("tsconfig.json");
});
