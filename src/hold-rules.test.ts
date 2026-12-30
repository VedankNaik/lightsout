// Acceptance tests for the shared hold rules exported from hold.ts: isHeld, isCi, isAgentFile,
// and that each rule is written once in src.
// Not covered: checks/tests-not-weakened.mjs (keeps its own copy on purpose), backslash handling
// of the path argument itself (callers normalise it), dependency/config/removed-test rules.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import * as hold from "./hold.ts";
import { Target } from "./config.ts";

const fn = <T extends unknown[]>(name: string) => (...a: T): boolean => (hold as any)[name](...a);
const isHeld = fn<[string, string[]]>("isHeld");
const isCi = fn<[string]>("isCi");
const isAgentFile = fn<[string]>("isAgentFile");

test("isHeld: exact file entry matches only that file", () => {
  expect(isHeld("checks/run.sh", ["checks/run.sh"])).toBe(true);
  expect(isHeld("checks/run.sh.bak", ["checks/run.sh"])).toBe(false);
  expect(isHeld("sub/checks/run.sh", ["checks/run.sh"])).toBe(false);
});

test("isHeld: trailing slash holds the whole folder, not a sibling with the same prefix", () => {
  expect(isHeld("checks/a/b.sh", ["checks/"])).toBe(true);
  expect(isHeld("checks-extra/a.sh", ["checks/"])).toBe(false);
  expect(isHeld("checks", ["checks/"])).toBe(false);
});

test("isHeld: entries are normalised (backslashes, leading ./)", () => {
  expect(isHeld("checks/a.sh", [".\\checks\\"])).toBe(true);
  expect(isHeld("checks/a.sh", ["./checks/a.sh"])).toBe(true);
  expect(isHeld("checks/a.sh", ["checks\\a.sh"])).toBe(true);
});

test("isHeld: empty hold list and unrelated entries hold nothing (clean control)", () => {
  expect(isHeld("src/a.ts", [])).toBe(false);
  expect(isHeld("src/a.ts", ["checks/", "docs/x.md"])).toBe(false);
});

test("isCi: CI paths", () => {
  for (const p of [".github/workflows/ci.yml", ".github/CODEOWNERS", ".azure-pipelines/build.yml", "azure-pipelines.yml", "services/api/azure-pipelines.yml"]) expect(isCi(p), p).toBe(true);
});

test("isCi: ordinary and look-alike paths are not CI", () => {
  for (const p of ["src/a.ts", "docs/github/x.md", "src/.github/x.yml", "azure-pipelines.yaml", "my-azure-pipelines.yml", "CLAUDE.md"]) expect(isCi(p), p).toBe(false);
});

test("isAgentFile: agent instruction paths", () => {
  for (const p of ["CLAUDE.md", "AGENTS.md", "pkg/CLAUDE.md", "docs/AGENTS.md", ".claude/settings.json", ".claude/agents/x.md"]) expect(isAgentFile(p), p).toBe(true);
});

test("isAgentFile: ordinary and look-alike paths are not agent files", () => {
  for (const p of ["src/a.ts", "README.md", "claude.md", "CLAUDE.md.bak", "src/.claude/x.md", ".github/workflows/ci.yml"]) expect(isAgentFile(p), p).toBe(false);
});

test("a CI change is still held as CI and never as agent instructions", () => {
  expect(hold.mergeHoldReason([{ status: "M", path: ".github\\workflows\\ci.yml" }])).toBe("touches CI: .github/workflows/ci.yml");
  expect(hold.humanOnlyFiles([{ status: "M", path: ".claude/x.md" }, { status: "M", path: "src/a.ts" }])).toEqual([".claude/x.md"]);
});

test("config validation and merge hold agree on the same hold path", () => {
  const t = (hold: string[]) => Target.safeParse({ path: "/repo", hold, privateCheck: "/repo/checks/run.sh" });
  expect(t(["checks/"]).success).toBe(true);
  expect(t([]).success).toBe(false);
  expect(isHeld("checks/run.sh", ["checks/"])).toBe(true);
});

test("each rule is written once in src", () => {
  const holdSrc = readFileSync(new URL("./hold.ts", import.meta.url), "utf8");
  const configSrc = readFileSync(new URL("./config.ts", import.meta.url), "utf8");
  const count = (s: string, needle: string) => s.split(needle).length - 1;
  expect(count(holdSrc, '".azure-pipelines"')).toBe(1);
  expect(count(holdSrc, '"azure-pipelines.yml"')).toBe(1);
  expect(count(holdSrc, "AGENT_FILES.has")).toBe(1);
  expect(count(holdSrc, 'endsWith("/")')).toBe(1);
  expect(configSrc).not.toContain('endsWith("/")');
});
