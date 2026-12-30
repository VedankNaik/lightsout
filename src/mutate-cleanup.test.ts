// Acceptance tests: a failure to remove mutationRun's temp directory never discards the result,
// is logged naming the folder, removal is retried, and a cut-short run still reports the bugs that ran.
// Not covered: the real Windows EPERM itself (simulated by a throwing rmSync), killing child processes
// of a timed-out shell (#172), and how run.ts words the verify log line.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs", async (orig) => {
  const actual = await orig<typeof import("node:fs")>();
  return { ...actual, rmSync: vi.fn(actual.rmSync), __realRm: actual.rmSync };
});
const fs = await import("node:fs");
const { mutationRun } = await import("./mutate.ts");
const realRm = (fs as unknown as { __realRm: typeof rmSync }).__realRm;
const rmMock = fs.rmSync as unknown as ReturnType<typeof vi.fn>;

const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8" });
const isMutDir = (p: unknown) => String(p).includes("lightsout-mutate-");

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "mut-cleanup-"));
  g(dir, "init", "-q");
  g(dir, "config", "user.email", "t@t");
  g(dir, "config", "user.name", "t");
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src", "a.js"), "exports.f = (n) => n <= 4;\n");
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "base");
  const base = g(dir, "rev-parse", "HEAD").trim();
  writeFileSync(join(dir, "src", "a.js"), "// header\nexports.f = (n) => n <= 5;\nexports.g = () => true;\n");
  writeFileSync(join(dir, "src", "a.strict.js"), "const a = require('./a.js'); if (a.f(6)) process.exit(1);\n");
  // Fails on the first planted bug (n > 5), hangs on the second (5 + 1).
  writeFileSync(join(dir, "src", "hang.js"), "const s = require('fs').readFileSync(require('path').join(__dirname, 'a.js'), 'utf8');\nif (s.includes('5 + 1')) setTimeout(() => {}, 60000); else process.exit(1);\n");
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "work");
  return { dir, base };
}

function spyLogs() {
  const lines: string[] = [];
  const grab = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); return true; };
  vi.spyOn(console, "error").mockImplementation(grab);
  vi.spyOn(console, "warn").mockImplementation(grab);
  vi.spyOn(console, "log").mockImplementation(grab);
  vi.spyOn(process.stderr, "write").mockImplementation(grab as never);
  vi.spyOn(process.stdout, "write").mockImplementation(grab as never);
  return lines;
}

const failRemoval = () => {
  const dirs: string[] = [];
  rmMock.mockImplementation(((p: string, ...rest: unknown[]) => {
    if (isMutDir(p)) { dirs.push(String(p)); throw Object.assign(new Error(`EPERM, Permission denied: '${p}'`), { code: "EPERM" }); }
    return (realRm as (...a: unknown[]) => void)(p, ...rest);
  }) as never);
  return dirs;
};

afterEach(() => {
  vi.restoreAllMocks();
  rmMock.mockReset();
  rmMock.mockImplementation(realRm as never);
});

const strict = (dir: string, base: string, extra: Partial<Parameters<typeof mutationRun>[0]> = {}) =>
  mutationRun({ worktree: dir, base, setup: [], sealedCommand: "node src/a.strict.js", sealedPaths: ["src/a.strict.js", "src/hang.js"], cap: 10, ...extra });

describe("mutationRun temp directory removal", () => {
  it("control: a normal run returns the same counts, removes its folder and logs nothing about it", () => {
    const { dir, base } = repo();
    const dirs: string[] = [];
    rmMock.mockImplementation(((p: string, ...rest: unknown[]) => { if (isMutDir(p)) dirs.push(String(p)); return (realRm as (...a: unknown[]) => void)(p, ...rest); }) as never);
    const logs = spyLogs();
    try {
      const r = strict(dir, base)!;
      expect(r).toMatchObject({ planted: 3, caught: 2, cutShort: false });
      expect(r.survived).toEqual([{ file: "src/a.js", line: 3, from: "true", to: "false" }]);
      expect(dirs.length).toBeGreaterThan(0);
      for (const d of dirs) expect(existsSync(d)).toBe(false);
      expect(logs.filter((l) => l.includes("lightsout-mutate-"))).toEqual([]);
    } finally { realRm(dir, { recursive: true, force: true }); }
  });

  it("returns the result when removing the folder fails, and logs the folder name", () => {
    const { dir, base } = repo();
    const dirs = failRemoval();
    const logs = spyLogs();
    try {
      let r: ReturnType<typeof mutationRun>;
      expect(() => { r = strict(dir, base); }).not.toThrow();
      expect(r!).toMatchObject({ planted: 3, caught: 2, cutShort: false });
      expect(r!.survived).toEqual([{ file: "src/a.js", line: 3, from: "true", to: "false" }]);
      expect(dirs.length).toBeGreaterThan(0);
      expect(logs.some((l) => l.includes(dirs[0]))).toBe(true);
    } finally { for (const d of new Set(dirs)) realRm(d, { recursive: true, force: true }); realRm(dir, { recursive: true, force: true }); }
  });

  it("retries removal for a short while (maxRetries and retryDelay set)", () => {
    const { dir, base } = repo();
    const seen: Record<string, unknown>[] = [];
    rmMock.mockImplementation(((p: string, opts: Record<string, unknown>) => {
      if (isMutDir(p)) seen.push(opts);
      return (realRm as (...a: unknown[]) => void)(p, opts);
    }) as never);
    try {
      strict(dir, base);
      expect(seen.length).toBeGreaterThan(0);
      expect(seen[0].maxRetries as number).toBeGreaterThanOrEqual(3);
      expect(seen[0].retryDelay as number).toBeGreaterThan(0);
      expect((seen[0].maxRetries as number) * (seen[0].retryDelay as number)).toBeLessThanOrEqual(30_000);
      expect(seen[0]).toMatchObject({ recursive: true, force: true });
    } finally { realRm(dir, { recursive: true, force: true }); }
  });

  it("a run that hits the time limit still reports the bugs that ran, marked cut short, even when removal fails", () => {
    const { dir, base } = repo();
    const dirs = failRemoval();
    spyLogs();
    try {
      const r = mutationRun({ worktree: dir, base, setup: [], sealedCommand: "node src/hang.js", sealedPaths: ["src/a.strict.js", "src/hang.js"], cap: 10, timeLimitMs: 4000 });
      expect(r).toBeDefined();
      expect(r).toMatchObject({ planted: 1, caught: 1, cutShort: true });
      expect(r!.survived).toEqual([]);
    } finally { for (const d of new Set(dirs)) realRm(d, { recursive: true, force: true }); realRm(dir, { recursive: true, force: true }); }
  }, 30_000);
});
