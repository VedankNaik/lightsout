// Acceptance tests for "a renamed or moved test file is not a removed test".
// Not covered: the full advance() flow with a real PR/merge, the agent review of a held PR, and rename similarity
// thresholds below/above 50% beyond the exact-copy case. The temp-repo test takes the git arguments for the
// changed-file list from src/run.ts itself, so it exercises what run.ts really asks git for.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { humanOnlyFiles, mergeHoldReason, parseNameStatus } from "./hold.ts";

const M = (path: string) => ({ status: "M", path });

test("parseNameStatus: M, D, A, R100 and C075 in -z output, one entry each, none misaligned", () => {
  const out = ["M", "src/a.ts", "D", "src/b.ts", "A", "src/c.ts", "R100", "test/foo.test.ts", "test/sub/foo.test.ts", "C075", "src/d.ts", "src/d2.ts", "M", "src/e.ts", ""].join("\0");
  expect(parseNameStatus(out)).toEqual([
    { status: "M", path: "src/a.ts" },
    { status: "D", path: "src/b.ts" },
    { status: "A", path: "src/c.ts" },
    { status: "R100", path: "test/sub/foo.test.ts", from: "test/foo.test.ts" },
    { status: "C075", path: "src/d2.ts", from: "src/d.ts" },
    { status: "M", path: "src/e.ts" },
  ]);
});

test("parseNameStatus: plain entries have no from (control)", () => {
  const got = parseNameStatus(["M", "a.ts", "D", "b.ts", ""].join("\0"));
  expect(got).toEqual([{ status: "M", path: "a.ts" }, { status: "D", path: "b.ts" }]);
  expect(got.every((f) => !("from" in f) || f.from === undefined)).toBe(true);
});

test("mergeHoldReason: a renamed test is not a removed test", () => {
  expect(mergeHoldReason([{ status: "R100", path: "test/sub/foo.test.ts", from: "test/foo.test.ts" }])).toBeUndefined();
  expect(mergeHoldReason([{ status: "R090", path: "src/b.spec.ts", from: "src/a.spec.ts" }, M("src/x.ts")])).toBeUndefined();
});

test("mergeHoldReason: a deleted test is still held, a rename beside it does not hide it", () => {
  expect(mergeHoldReason([{ status: "D", path: "test/foo.test.ts" }])).toBe("touches removed tests: test/foo.test.ts");
  expect(mergeHoldReason([{ status: "R100", path: "test/sub/a.test.ts", from: "test/a.test.ts" }, { status: "D", path: "test/b.test.ts" }])).toBe("touches removed tests: test/b.test.ts");
});

test("mergeHoldReason: moving CLAUDE.md away is still agent instructions, humanOnlyFiles returns it", () => {
  const files = [{ status: "R100", path: "docs/old-claude.md", from: "CLAUDE.md" }];
  expect(mergeHoldReason(files)).toBe("touches agent instructions: docs/old-claude.md");
  expect(humanOnlyFiles(files)).toContain("docs/old-claude.md");
  expect(humanOnlyFiles(files)).toHaveLength(1);
});

test("mergeHoldReason: moving a file into a protected place matches the new path too", () => {
  expect(mergeHoldReason([{ status: "R100", path: ".github/workflows/ci.yml", from: "ci.yml" }])).toBe("touches CI: .github/workflows/ci.yml");
  expect(humanOnlyFiles([{ status: "R100", path: ".github/ci.yml", from: "ci.yml" }])).toEqual([".github/ci.yml"]);
});

test("mergeHoldReason: moving a file out of a hold folder is still held; moving within the open tree is not", () => {
  expect(mergeHoldReason([{ status: "R100", path: "src/x.ts", from: "src/gate/x.ts" }], ["src/gate/"])).toBe("touches safety-critical files: src/x.ts");
  expect(mergeHoldReason([{ status: "R100", path: "src/y.ts", from: "src/x.ts" }], ["src/gate/"])).toBeUndefined();
});

test("mergeHoldReason: a renamed dependency or config file is still held via its old path", () => {
  expect(mergeHoldReason([{ status: "R100", path: "old/pkg.txt", from: "package.json" }])).toBe("touches dependencies: old/pkg.txt");
  expect(mergeHoldReason([{ status: "R100", path: "cfg/a.txt", from: "vitest.config.ts" }])).toBe("touches test or build config: cfg/a.txt");
});

// ---- real git repo, using the git arguments run.ts uses ----
function runGitArgs(): string[] {
  const src = readFileSync(join(import.meta.dirname, "run.ts"), "utf8");
  const m = /\[\s*"diff",\s*"--name-status"([^\]]*)\]/.exec(src);
  if (!m) throw new Error("name-status call not found in run.ts");
  const rest = [...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!).filter((a) => a.startsWith("-"));
  return ["diff", "--name-status", ...rest];
}

function repo(): { dir: string; g: (...a: string[]) => string; put: (p: string, c: string) => void; list: (from: string, to: string) => ReturnType<typeof parseNameStatus> } {
  const dir = mkdtempSync(join(tmpdir(), "hold-rename-"));
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  const g = (...a: string[]) => execFileSync("git", a, { cwd: dir, env, encoding: "utf8" });
  g("init", "-q");
  const put = (p: string, c: string) => {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  };
  const list = (from: string, to: string) => parseNameStatus(g(...runGitArgs(), from, to));
  return { dir, g, put, list };
}

const body = Array.from({ length: 30 }, (_, i) => `line ${i} of a realistic test body`).join("\n") + "\n";

test("temp repo: moving a test unchanged is not held; deleting it is; CLAUDE.md move and hold-folder move are", () => {
  const r = repo();
  r.put("test/foo.test.ts", body);
  r.put("CLAUDE.md", "# rules\n".repeat(10));
  r.put("src/gate/x.ts", "export const x = 1;\nexport const y = 2;\nexport const z = 3;\n");
  r.put("src/keep.ts", "export {};\n");
  r.g("add", "-A");
  r.g("commit", "-qm", "base");
  const base = r.g("rev-parse", "HEAD").trim();

  // move test
  mkdirSync(join(r.dir, "test/sub"), { recursive: true });
  r.g("mv", "test/foo.test.ts", "test/sub/foo.test.ts");
  r.g("commit", "-qm", "move");
  expect(mergeHoldReason(r.list(base, "HEAD"))).toBeUndefined();

  // delete the (moved) test, from the same base: net effect is the old test gone
  r.g("rm", "-q", "test/sub/foo.test.ts");
  r.g("commit", "-qm", "delete");
  expect(mergeHoldReason(r.list(base, "HEAD"))).toBe("touches removed tests: test/foo.test.ts");
});

test("temp repo: renaming CLAUDE.md and moving out of a hold folder are still held", () => {
  const r = repo();
  r.put("CLAUDE.md", "# rules\n".repeat(10));
  r.put("src/gate/x.ts", "export const x = 1;\nexport const y = 2;\nexport const z = 3;\n");
  r.put("test/foo.test.ts", body);
  r.g("add", "-A");
  r.g("commit", "-qm", "base");
  const base = r.g("rev-parse", "HEAD").trim();

  r.g("mv", "CLAUDE.md", "docs-old-claude.md");
  r.g("commit", "-qm", "claude");
  const files = r.list(base, "HEAD");
  expect(files).toEqual([{ status: "R100", path: "docs-old-claude.md", from: "CLAUDE.md" }]);
  expect(mergeHoldReason(files)).toBe("touches agent instructions: docs-old-claude.md");
  expect(humanOnlyFiles(files)).toEqual(["docs-old-claude.md"]);

  const base2 = r.g("rev-parse", "HEAD").trim();
  r.g("mv", "src/gate/x.ts", "src/x.ts");
  r.g("commit", "-qm", "gate");
  const files2 = r.list(base2, "HEAD");
  expect(files2).toEqual([{ status: "R100", path: "src/x.ts", from: "src/gate/x.ts" }]);
  expect(mergeHoldReason(files2, ["src/gate/"])).toBe("touches safety-critical files: src/x.ts");

  // control: a plain edit still merges
  const base3 = r.g("rev-parse", "HEAD").trim();
  r.put("src/other.ts", "export {};\n");
  r.g("add", "-A");
  r.g("commit", "-qm", "plain");
  expect(mergeHoldReason(r.list(base3, "HEAD"), ["src/gate/"])).toBeUndefined();
});
