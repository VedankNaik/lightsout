import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./git.ts";
import { defaultHome, listTasks, type TaskRecord } from "./task.ts";

export type BenchEntry = {
  runId: string;
  task: { id: string; title: string; body: string; source: string };
  baseSha: string;
  sealed: { path: string; sha256: string; content: string }[];
};

const SEALED_COMMIT_MESSAGE = "Add sealed acceptance tests";

/** The commit a Task started from: `baseSha` when saved, else the parent of the oldest sealed-tests commit on the PR branch. */
function baseOf(rec: TaskRecord, repo: string): string {
  if (rec.baseSha) return rec.baseSha;
  if (!rec.head) throw new Error("no baseSha and no head to search for the sealed commit");
  let sealedCommit: string | undefined;
  try {
    sealedCommit = git(repo, ["log", "--reverse", "--format=%H", "--grep", `^${SEALED_COMMIT_MESSAGE}$`, rec.head]).split(/\r?\n/).find(Boolean);
  } catch (e) {
    throw new Error(`cannot read head ${rec.head} in ${repo}: ${(e as Error).message.split("\n")[0]}`);
  }
  if (!sealedCommit) throw new Error(`no "${SEALED_COMMIT_MESSAGE}" commit found on ${rec.head}`);
  try {
    return git(repo, ["rev-parse", `${sealedCommit}^`]);
  } catch {
    throw new Error(`sealed commit ${sealedCommit} has no parent`);
  }
}

function entryOf(rec: TaskRecord, repo: string): BenchEntry {
  const sealed = (rec.sealed ?? []).map((s) => {
    const file = join(rec.runDir, "sealed", s.path);
    if (!existsSync(file)) throw new Error(`sealed file ${s.path} is missing from the Run folder`);
    const buf = readFileSync(file);
    if (createHash("sha256").update(buf).digest("hex") !== s.sha256) throw new Error(`sealed file ${s.path} does not match its recorded sha256`);
    return { path: s.path, sha256: s.sha256, content: buf.toString("utf8") };
  });
  const { id, title, body, source } = rec.task;
  return { runId: rec.runId, task: { id, title, body, source }, baseSha: baseOf(rec, repo), sealed };
}

/** Add merged Tasks with sealed tests to the suite file, keeping existing entries as they are. Returns one line per Task. */
export function benchInit(target: string, repo: string, suiteFile: string, home = defaultHome()): string[] {
  const entries: BenchEntry[] = existsSync(suiteFile) ? JSON.parse(readFileSync(suiteFile, "utf8")) : [];
  const known = new Set(entries.map((e) => e.runId));
  const lines: string[] = [];
  let added = 0;
  for (const rec of listTasks(target, home)) {
    if (!rec.merged || !rec.sealed?.length) continue;
    if (known.has(rec.runId)) {
      lines.push(`${rec.runId} kept`);
      continue;
    }
    try {
      entries.push(entryOf(rec, repo));
      known.add(rec.runId);
      added++;
      lines.push(`${rec.runId} added`);
    } catch (e) {
      lines.push(`${rec.runId} skipped: ${(e as Error).message}`);
    }
  }
  if (added > 0 || !existsSync(suiteFile)) writeFileSync(suiteFile, JSON.stringify(entries, null, 2));
  return lines;
}
