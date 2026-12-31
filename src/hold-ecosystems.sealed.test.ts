// Not covered: pyproject.toml (stays config), setup installing packages before the hold, the `hold` config list, rename handling.
import { expect, test } from "vitest";
import { mergeHoldReason } from "./hold.ts";

const M = (path: string) => ({ status: "M", path });

const FILES = [
  "requirements.txt", "uv.lock", "poetry.lock", "Pipfile", "Pipfile.lock",
  "go.mod", "go.sum", "Cargo.toml", "Cargo.lock", "pom.xml", "build.gradle", "build.gradle.kts", "gradle.lockfile",
  "Gemfile", "Gemfile.lock", "composer.json", "composer.lock", "packages.lock.json",
];

test("hold: manifests and lock files of other ecosystems are dependencies", () => {
  for (const p of FILES) expect(mergeHoldReason([M(p)]), p).toBe(`touches dependencies: ${p}`);
});

test("hold: dependency files in a subfolder", () => {
  for (const p of ["services/api/requirements.txt", "crates/core/Cargo.toml", "backend/go.mod", "app/Gemfile.lock"]) expect(mergeHoldReason([M(p)]), p).toBe(`touches dependencies: ${p}`);
});

test("hold: .csproj, .fsproj and .vbproj files are dependencies", () => {
  for (const p of ["App.csproj", "src/Web/Web.Api.csproj", "Lib.fsproj", "Old.vbproj"]) expect(mergeHoldReason([M(p)]), p).toBe(`touches dependencies: ${p}`);
});

test("hold: a mixed change lists the dependency file", () => {
  expect(mergeHoldReason([M("src/main.go"), M("go.mod"), M("README.md")])).toBe("touches dependencies: go.mod");
});

test("hold: look-alike names are not dependencies", () => {
  for (const p of ["requirements.md", "docs/requirements.txt.md", "src/go.modules.ts", "Cargo.toml.md", "csproj.md", "src/Gemfile.ts", "notes/pom.xml.txt"]) expect(mergeHoldReason([M(p)]), p).toBeUndefined();
});

test("hold: control, ordinary source changes still merge and pyproject stays config", () => {
  expect(mergeHoldReason([M("src/a.ts"), M("README.md"), M("app/main.py"), { status: "A", path: "lib/util.rs" }])).toBeUndefined();
  expect(mergeHoldReason([M("pyproject.toml")])).toBe("touches test or build config: pyproject.toml");
  expect(mergeHoldReason([M("package.json")])).toBe("touches dependencies: package.json");
});
