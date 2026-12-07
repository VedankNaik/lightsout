import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { Target } from "./config.ts";
import { git } from "./git.ts";
import { draftTarget, initTarget } from "./init.ts";

function repo(files: Record<string, string>, origin?: string): string {
  const cwd = mkdtempSync(join(tmpdir(), "init-"));
  git(cwd, ["init", "-q", "-b", "main"]);
  if (origin) git(cwd, ["remote", "add", "origin", origin]);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(cwd, name), text);
  return cwd;
}

const placeholder = "TODO: describe this repo and its stack.";

test("pnpm repo with typecheck and test scripts, GitHub origin", () => {
  const cwd = repo(
    { "pnpm-lock.yaml": "", "package.json": JSON.stringify({ scripts: { test: "x", typecheck: "y", build: "z" } }) },
    "https://github.com/a/b.git",
  );
  const draft = draftTarget(cwd);
  expect(draft).toEqual({
    path: resolve(cwd),
    base: "main",
    intake: "github",
    delivery: "pr",
    merge: false,
    planGate: false,
    instructions: placeholder,
    setup: ["pnpm install --frozen-lockfile"],
    gate: ["pnpm typecheck", "pnpm test"],
  });
  expect(Target.safeParse(draft).success).toBe(true);
});

test("npm repo with only a test script, no origin", () => {
  const cwd = repo({ "package-lock.json": "{}", "package.json": JSON.stringify({ scripts: { test: "x" } }) });
  const draft = draftTarget(cwd);
  expect(draft).toMatchObject({ intake: "text", setup: ["npm ci"], gate: ["npm run test"] });
  expect(Target.safeParse(draft).success).toBe(true);
});

test("no package.json: empty setup and gate; Azure DevOps origin", () => {
  const cwd = repo({}, "https://dev.azure.com/org/proj/_git/repo");
  const draft = draftTarget(cwd);
  expect(draft).toMatchObject({ intake: "azure-boards", setup: [], gate: [] });
  expect(Target.safeParse(draft).success).toBe(true);
});

test("initTarget writes the file and refuses to overwrite", () => {
  const cwd = repo({});
  const dir = mkdtempSync(join(tmpdir(), "targets-"));
  const { file } = initTarget("demo", cwd, dir);
  expect(existsSync(file)).toBe(true);
  expect(Target.safeParse(JSON.parse(readFileSync(file, "utf8"))).success).toBe(true);
  expect(() => initTarget("demo", cwd, dir)).toThrow(/already exists/);
});
