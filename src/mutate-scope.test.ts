// Acceptance tests: sealed test strength plants no bug in documentation or plain data files, and none on a line
// whose only change is its line ending; with nothing left the "No candidate line" text is used.
// Not covered: the full list of data extensions beyond those named in the Task (md, txt, json, yaml, lock),
// the cap/round-robin order, the time limit, and the temp-folder cleanup (see mutate.test.ts, mutate-cleanup.test.ts).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { mutationRun, mutationSection } from "./mutate.ts";

const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8" });

function repo(base: Record<string, string>, work: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "mut-scope-"));
  g(dir, "init", "-q", "-b", "main");
  g(dir, "config", "user.email", "t@t");
  g(dir, "config", "user.name", "t");
  g(dir, "config", "core.autocrlf", "false");
  const put = (files: Record<string, string>) => {
    for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); }
  };
  put({ "weak.always.js": "process.exit(0);\n", ...base });
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "base");
  const sha = g(dir, "rev-parse", "HEAD").trim();
  put(work);
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "work");
  return { dir, base: sha };
}
const run = (dir: string, base: string) =>
  mutationRun({ worktree: dir, base, setup: [], sealedCommand: "node weak.always.js", sealedPaths: ["weak.always.js"], cap: 50 })!;

const names = (r: ReturnType<typeof run>) => r.survived.map((x) => `${x.file}:${x.line} ${x.from} -> ${x.to}`).sort();

describe("mutationRun scope", () => {
  it("plants bugs in source of any language but never in documentation or plain data", () => {
    const { dir, base } = repo(
      { "src/old.js": "exports.a = 1;\n" },
      {
        "src/a.ts": "export const f = (n: number) => n < 5;\n",
        "src/b.py": "def g(n):\n    return n >= 7\n",
        "src/c.rs": "fn h(n: i32) -> bool { n > 2 }\n",
        "README.md": "# Docs\nUse a < b, then x > y. Retry 3 times when true.\n",
        "notes.txt": "if a == b and c != 4 then true\n",
        "data.json": '{ "enabled": true, "retries": 3 }\n',
        "ci/config.yaml": "enabled: true\nretries: 3\n",
        "package-lock.json": '{ "lockfileVersion": 3, "requires": true }\n',
        "yarn.lock": "version 1\nresolved true 2\n",
      },
    );
    try {
      const r = run(dir, base);
      expect(names(r)).toEqual([
        "src/a.ts:1 5 -> 5 + 1",
        "src/a.ts:1 < -> >=",
        "src/b.py:2 7 -> 7 + 1",
        "src/b.py:2 >= -> <",
        "src/c.rs:1 2 -> 2 + 1",
        "src/c.rs:1 > -> <=",
      ]);
      expect(r).toMatchObject({ planted: 6, caught: 0 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("plants nothing, and says so, when only documentation and data changed", () => {
    const { dir, base } = repo({ "src/a.js": "exports.f = (n) => n < 5;\n" }, { "README.md": "Use a < b when x > 3.\n", "data.json": '{ "on": true }\n', "pnpm-lock.yaml": "lockfileVersion: 9\nok: true\n" });
    try {
      const r = run(dir, base);
      expect(r).toMatchObject({ planted: 0, caught: 0, survived: [], cutShort: false });
      expect(mutationSection(r)).toContain("No candidate line was found among the changed lines");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("does not plant on lines whose only change is CRLF to LF, but does on a line that really changed", () => {
    const crlf = "exports.a = (n) => n < 3;\r\nexports.b = (n) => n > 4;\r\nexports.c = true;\r\n";
    const lf = "exports.a = (n) => n < 3;\nexports.b = (n) => n > 4;\nexports.c = false;\n";
    const { dir, base } = repo({ "src/b.js": crlf, "README.md": "a < b\r\nc > d\r\n" }, { "src/b.js": lf, "README.md": "a < b\nc > d\n" });
    try {
      const r = run(dir, base);
      expect(r.survived).toEqual([{ file: "src/b.js", line: 3, from: "false", to: "true" }]);
      expect(r).toMatchObject({ planted: 1, caught: 0 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("plants nothing, and says so, when the only change is converting line endings", () => {
    const crlf = "exports.a = (n) => n < 3;\r\nexports.b = (n) => n > 4;\r\n";
    const { dir, base } = repo({ "src/b.js": crlf }, { "src/b.js": crlf.replace(/\r\n/g, "\n") });
    try {
      const r = run(dir, base);
      expect(r).toMatchObject({ planted: 0, survived: [], cutShort: false });
      expect(mutationSection(r)).toContain("No candidate line was found");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("still plants on a line that changed both its content and its line ending", () => {
    const { dir, base } = repo({ "src/b.js": "exports.a = (n) => n < 3;\r\n" }, { "src/b.js": "exports.a = (n) => n < 4;\n" });
    try {
      expect(names(run(dir, base))).toEqual(["src/b.js:1 4 -> 4 + 1", "src/b.js:1 < -> >="]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
