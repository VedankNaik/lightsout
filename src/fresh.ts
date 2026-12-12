import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommands } from "./gate.ts";
import { git, gitOk } from "./git.ts";

/** Ignored and untracked paths in a worktree (folders collapsed, so `node_modules/` is one entry). */
export function strayFiles(cwd: string): string[] {
  return git(cwd, ["ls-files", "-o", "--exclude-standard", "--directory", "-z"]).split("\0").concat(
    git(cwd, ["ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z"]).split("\0"),
  ).filter(Boolean).filter((p, i, a) => a.indexOf(p) === i);
}

/**
 * ADR 0015: runs `target.setup`, the Gate and the sealed tests on a fresh detached checkout of the worktree's committed HEAD.
 * Detached, so nothing is written to the shared .git/config; the checkout is always removed. On failure `missing` lists the
 * ignored or untracked files in the agent's worktree that the commit lacks, minus what setup and the checks produced.
 */
export function freshCheck(o: {
  worktree: string;
  setup: string[];
  gate: string[];
  sealed?: { command: string; files: { path: string; sha256: string }[] };
}): { ok: boolean; output: string; missing: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "lightsout-fresh-"));
  const path = join(dir, "checkout");
  try {
    git(o.worktree, ["worktree", "add", "-q", "--detach", path, "HEAD"]);
    let output = "";
    const run = (commands: string[]) => {
      const r = runCommands(path, commands);
      output += r.output;
      return r.ok;
    };
    let ok = run(o.setup) && run(o.gate);
    if (ok && o.sealed) {
      for (const f of o.sealed.files) {
        const p = join(path, f.path);
        if (!existsSync(p) || createHash("sha256").update(readFileSync(p)).digest("hex") !== f.sha256) {
          output += `sealed file missing or changed in the clean checkout: ${f.path}\n`;
          ok = false;
        }
      }
      ok = ok && run([o.sealed.command]);
    }
    if (ok) return { ok, output, missing: [] };
    const made = new Set(strayFiles(path));
    return { ok, output, missing: strayFiles(o.worktree).filter((p) => !made.has(p)) };
  } finally {
    gitOk(o.worktree, ["worktree", "remove", "--force", path]);
    rmSync(dir, { recursive: true, force: true });
    gitOk(o.worktree, ["worktree", "prune"]);
  }
}

const list = (files: string[]) => files.slice(0, 50).map((f) => `- ${f}`).join("\n") + (files.length > 50 ? `\n- … and ${files.length - 50} more` : "");

export const freshRepairPrompt = (output: string, missing: string[]) => `lightsout ran the Gate and sealed tests again in a fresh checkout of your committed HEAD, and they failed, although they passed in your worktree. Something your build needs is on disk but not in the commit, usually a file that .gitignore ignores or that you never added. Fix it so a clean checkout passes (add the files, or fix the .gitignore rule), commit, and end with the same JSON result as before.

${missing.length ? `Ignored or untracked files in your worktree that are not in the commit (what setup produces is left out):\n\n${list(missing)}\n\n` : ""}${output.slice(-20_000)}`;

export const freshStopReason = (missing: string[]) => `the Gate or sealed tests fail in a fresh checkout of the commit${missing.length ? `; files in the worktree but not in the commit: ${missing.slice(0, 20).join(", ")}${missing.length > 20 ? ", …" : ""}` : ""}`;
