// Sealed acceptance tests for `pnpm lightsout bench --init <target>` (ADR 0017), driven through the real CLI
// with HOME pointed at a temp folder and real git in temp repos.
// NOT covered: running the bench itself (replaying Tasks), the exact JSON layout beyond the named fields
// (a top-level array or {entries: [...]} are both accepted), the exact wording of skip reasons, file locking,
// and Targets whose records are in other Targets' folders.
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, expect, test } from "vitest";
import { git } from "./git.ts";
import { saveTask, type TaskRecord } from "./task.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SEALED_MSG = "Add sealed acceptance tests";

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
});

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-"));
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const created: string[] = [];
afterEach(() => {
  for (const f of created.splice(0)) rmSync(f, { force: true });
});

type Commits = { base: string; sealed: string; head: string };

/**
 * Deliver one Task the way lightsout does: branch from main, build, merge main into the branch (main moved on meanwhile),
 * commit the sealed tests last, then merge the PR into main with a merge commit. Returns where the branch started.
 */
function deliver(repo: string, name: string): Commits {
  const base = git(repo, ["rev-parse", "main"]);
  git(repo, ["checkout", "-q", "-b", name]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", `Implement ${name}`]);
  git(repo, ["checkout", "-q", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", `main moves on during ${name}`]);
  git(repo, ["checkout", "-q", name]);
  git(repo, ["merge", "-q", "--no-ff", "-m", "Merge main into the Task branch", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", SEALED_MSG]);
  const sealed = git(repo, ["rev-parse", "HEAD"]);
  git(repo, ["checkout", "-q", "main"]);
  git(repo, ["merge", "-q", "--no-ff", "-m", `Merge pull request ${name}`, name]);
  git(repo, ["update-ref", "refs/remotes/origin/main", "main"]);
  return { base, sealed, head: sealed };
}

/** A repo with one delivered PR branch. */
function prRepo(): { repo: string; c: Commits } {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "base"]);
  return { repo, c: deliver(repo, "task-1") };
}

type Opts = { runId: string; title?: string; merged?: boolean; head?: string; baseSha?: string; files?: Record<string, string>; skipWrite?: string[]; hashOverride?: Record<string, string> };

function record(target: string, home: string, o: Opts): TaskRecord {
  const runDir = join(home, "runs", target, o.runId);
  const files = o.files ?? { "src/feature.sealed.test.ts": `test("${o.runId}", () => {});\n` };
  for (const [p, content] of Object.entries(files)) {
    if (o.skipWrite?.includes(p)) continue;
    mkdirSync(dirname(join(runDir, "sealed", p)), { recursive: true });
    writeFileSync(join(runDir, "sealed", p), content);
  }
  const rec = {
    target,
    runId: o.runId,
    task: { id: `i-${o.runId}`, title: o.title ?? `Title ${o.runId}`, body: `Body of ${o.runId}\nsecond line`, source: "github" },
    state: "done",
    branch: `b-${o.runId}`,
    worktree: join(home, "wt", o.runId),
    base: "refs/remotes/origin/main",
    baseSha: o.baseSha,
    runDir,
    costUsd: 0,
    head: o.head,
    merged: o.merged ?? true,
    sealed: Object.entries(files).map(([path, content]) => ({ path, sha256: o.hashOverride?.[path] ?? sha(content) })),
    history: [{ state: "intake", at: "2026-12-01T00:00:00.000Z" }],
  } as TaskRecord;
  saveTask(rec, home);
  return rec;
}

function setup(repo: string) {
  const target = `bench-${randomUUID().slice(0, 8)}`;
  const file = join(root, "targets", `${target}.json`);
  writeFileSync(file, JSON.stringify({ path: repo, base: "main", delivery: "pr", notify: [] }));
  const out = join(root, "targets", `${target}.bench.json`);
  created.push(file, out);
  return { target, out, home: tmp() };
}

function init(target: string, home: string) {
  const r = spawnSync(process.execPath, ["src/cli.ts", "bench", "--init", target], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  // Records live in <home>/.lightsout/tasks, which is where the CLI looks.
  return { stdout: r.stdout ?? "", stderr: r.stderr ?? "", status: r.status, all: `${r.stdout}\n${r.stderr}` };
}

// saveTask's `home` is the .lightsout folder itself.
const lsHome = (home: string) => join(home, ".lightsout");

function entriesOf(out: string): any[] {
  const j = JSON.parse(readFileSync(out, "utf8"));
  return Array.isArray(j) ? j : j.entries;
}
const lineFor = (stdout: string, runId: string) => stdout.split(/\r?\n/).filter((l) => l.includes(runId));

test("two merged records with sealed tests are written; the unmerged one and the one without sealed files are not", () => {
  const { repo, c } = prRepo();
  const { target, out, home } = setup(repo);
  const h = lsHome(home);
  const fA = { "src/a.sealed.test.ts": 'import { a } from "./a.ts";\ntest("a", () => { expect(a(2)).toBe(4); });\n', "src/a2.sealed.test.ts": "// second file\n" };
  record(target, h, { runId: "20261201000001", head: c.head, files: fA });
  record(target, h, { runId: "20261201000002", head: c.head });
  record(target, h, { runId: "20261201000003", head: c.head, merged: false });
  record(target, h, { runId: "20261201000004", head: c.head, files: {} });

  const r = init(target, home);
  expect(r.status).toBe(0);
  const entries = entriesOf(out);
  expect(entries.map((e) => e.runId).sort()).toEqual(["20261201000001", "20261201000002"]);
  const a = entries.find((e) => e.runId === "20261201000001");
  expect(a.baseSha).toBe(c.base);
  expect(a.task).toMatchObject({ id: "i-20261201000001", title: "Title 20261201000001", body: "Body of 20261201000001\nsecond line", source: "github" });
  expect(a.sealed).toHaveLength(2);
  const f = a.sealed.find((s: any) => s.path === "src/a.sealed.test.ts");
  expect(f.content).toBe(fA["src/a.sealed.test.ts"]);
  expect(f.sha256).toBe(sha(fA["src/a.sealed.test.ts"]));
  expect(lineFor(r.stdout, "20261201000001")[0]).toContain("added");
  expect(lineFor(r.stdout, "20261201000002")[0]).toContain("added");
});

test("a record with baseSha uses it, even when it differs from the sealed commit's parent and head is unknown", () => {
  const { repo } = prRepo();
  const { target, out, home } = setup(repo);
  const pinned = "ab".repeat(20);
  record(target, lsHome(home), { runId: "20261201000001", baseSha: pinned });
  init(target, home);
  expect(entriesOf(out)[0].baseSha).toBe(pinned);
});

test("without baseSha: each Task gets where its own branch left main, never a commit holding its build", () => {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "root"]);
  const first = deliver(repo, "task-1");
  const second = deliver(repo, "task-2"); // starts after task-1 merged, so its history holds task-1's sealed commit too
  const { target, out, home } = setup(repo);
  record(target, lsHome(home), { runId: "20261201000001", head: first.head });
  record(target, lsHome(home), { runId: "20261201000002", head: second.head });
  const r = init(target, home);
  expect(r.status).toBe(0);
  const [a, b] = entriesOf(out);
  expect(a.baseSha).toBe(first.base);
  expect(b.baseSha).toBe(second.base);
  expect(b.baseSha).not.toBe(git(repo, ["rev-parse", `${second.sealed}^`])); // the sealed commit comes after the build
  expect(git(repo, ["log", "--format=%s", b.baseSha])).not.toContain("Implement task-2");
});

test("without baseSha and with an unknown head or no sealed commit: skipped with a reason, others still written", () => {
  const { repo, c } = prRepo();
  const { target, out, home } = setup(repo);
  const h = lsHome(home);
  record(target, h, { runId: "20261201000001", head: c.head });
  record(target, h, { runId: "20261201000002" }); // no head, no baseSha
  record(target, h, { runId: "20261201000003", head: c.base }); // head has no sealed commit in its history
  const r = init(target, home);
  expect(entriesOf(out).map((e) => e.runId)).toEqual(["20261201000001"]);
  expect(lineFor(r.stdout, "20261201000002")[0]).toMatch(/skipped: \S/);
  expect(lineFor(r.stdout, "20261201000003")[0]).toMatch(/skipped: \S/);
});

test("a missing sealed file or a sha256 mismatch skips that Task with a reason; the others are written", () => {
  const { repo, c } = prRepo();
  const { target, out, home } = setup(repo);
  const h = lsHome(home);
  record(target, h, { runId: "20261201000001", head: c.head });
  record(target, h, { runId: "20261201000002", head: c.head, skipWrite: ["src/feature.sealed.test.ts"] });
  record(target, h, { runId: "20261201000003", head: c.head, hashOverride: { "src/feature.sealed.test.ts": sha("something else") } });
  record(target, h, { runId: "20261201000004", head: c.head });
  const r = init(target, home);
  expect(entriesOf(out).map((e) => e.runId).sort()).toEqual(["20261201000001", "20261201000004"]);
  expect(lineFor(r.stdout, "20261201000002")[0]).toMatch(/skipped: \S/);
  expect(lineFor(r.stdout, "20261201000003")[0]).toMatch(/skipped: \S/);
  expect(lineFor(r.stdout, "20261201000001")[0]).toContain("added");
});

test("a second --init after a third merged Task adds one entry and leaves the first two unchanged", () => {
  const { repo, c } = prRepo();
  const { target, out, home } = setup(repo);
  const h = lsHome(home);
  record(target, h, { runId: "20261201000001", head: c.head });
  record(target, h, { runId: "20261201000002", head: c.head });
  init(target, home);
  expect(existsSync(out)).toBe(true);

  // Hand-edit an existing entry, then change its record too: append-only must keep the file's version.
  const j = JSON.parse(readFileSync(out, "utf8"));
  const list: any[] = Array.isArray(j) ? j : j.entries;
  list[0].task.title = "EDITED IN BENCH FILE";
  writeFileSync(out, JSON.stringify(j, null, 2));
  record(target, h, { runId: "20261201000001", head: c.head, title: "Changed in record" });
  const before = entriesOf(out);

  record(target, h, { runId: "20261201000003", head: c.head });
  const r = init(target, home);
  const after = entriesOf(out);
  expect(after).toHaveLength(3);
  expect(after.slice(0, 2)).toEqual(before);
  expect(after[2].runId).toBe("20261201000003");
  expect(lineFor(r.stdout, "20261201000001")[0]).toContain("kept");
  expect(lineFor(r.stdout, "20261201000002")[0]).toContain("kept");
  expect(lineFor(r.stdout, "20261201000003")[0]).toContain("added");
});
