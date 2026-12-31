import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommands, timeoutReason } from "./gate.ts";
import { git, gitOk } from "./git.ts";

/** Ignored and untracked paths in a worktree (folders collapsed, so `node_modules/` is one entry). */
export function strayFiles(cwd: string): string[] {
  return git(cwd, ["ls-files", "-o", "--exclude-standard", "--directory", "-z"]).split("\0").concat(
    git(cwd, ["ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z"]).split("\0"),
  ).filter(Boolean).filter((p, i, a) => a.indexOf(p) === i);
}

/** Who gave the verdict; absent means the private check. */
export type VerdictSource = "private check" | "review";
export type PrivateVerdict = { kind: "accepted" } | { kind: "repair" | "refused"; last: string; source?: VerdictSource };
const PRIVATE_CHECK_TIMEOUT_MS = 30 * 60_000;
// The check's own last output line; the "$ command" header counts only when it printed nothing.
const lastLine = (output: string, command: string) => {
  const lines = output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).filter((l) => l !== `$ ${command}`);
  return lines.at(-1) ?? "no output";
};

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
  /** ADR 0006: the Target's private check; runs last, only when everything else passed. */
  privateCheck?: { command: string; base: string; sealedRun: string; env?: NodeJS.ProcessEnv };
  review?: (checkout: string) => PrivateVerdict;
  /** Time limit for each setup, Gate and sealed command. */
  commandTimeoutMs?: number;
}): { ok: boolean; output: string; missing: string[]; verdict?: PrivateVerdict; timedOut?: string } {
  const dir = mkdtempSync(join(tmpdir(), "lightsout-fresh-"));
  const path = join(dir, "checkout");
  try {
    git(o.worktree, ["worktree", "add", "-q", "--detach", path, "HEAD"]);
    let output = "";
    let timedOut: string | undefined;
    const run = (commands: string[], what: string) => {
      const r = runCommands(path, commands, { timeoutMs: o.commandTimeoutMs });
      output += r.output;
      if (r.timedOut !== undefined) timedOut = timeoutReason(what, r.timedOut, o.commandTimeoutMs!);
      return r.ok;
    };
    let ok = run(o.setup, "setup") && run(o.gate, "Gate");
    if (ok && o.sealed) {
      for (const f of o.sealed.files) {
        const p = join(path, f.path);
        if (!existsSync(p) || createHash("sha256").update(readFileSync(p)).digest("hex") !== f.sha256) {
          output += `sealed file missing or changed in the clean checkout: ${f.path}\n`;
          ok = false;
        }
      }
      ok = ok && run([o.sealed.command], "sealed test");
    }
    if (timedOut) return { ok: false, output, missing: [], timedOut };
    if (ok && o.privateCheck) {
      const r = runCommands(path, [o.privateCheck.command], { env: { ...o.privateCheck.env, LIGHTSOUT_BASE: o.privateCheck.base, LIGHTSOUT_SEALED_RUN: o.privateCheck.sealedRun }, timeoutMs: PRIVATE_CHECK_TIMEOUT_MS });
      output += r.output;
      // cmd.exe answers a missing program with exit 1, which must not pass for a repair.
      const missingProgram = /is not recognized as an internal or external command|command not found/i.test(r.output);
      const last = lastLine(r.output, o.privateCheck.command);
      const verdict: PrivateVerdict = r.status === 0 ? { kind: "accepted" } : r.status === 1 && !missingProgram ? { kind: "repair", last } : { kind: "refused", last };
      if (verdict.kind !== "accepted" || !o.review) return { ok: verdict.kind === "accepted", output, missing: [], verdict };
    }
    if (ok && o.review) {
      const verdict = o.review(path);
      if (verdict.kind !== "accepted") output += "\nAutomated review: " + verdict.last + "\n";
      return { ok: verdict.kind === "accepted", output, missing: [], verdict };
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

export const privateRepairPrompt = (output: string, source: VerdictSource = "private check") => `lightsout ran the Gate and sealed tests in a fresh checkout of your committed HEAD and they passed. Then ${source === "review" ? "lightsout's automated review, made by reviewer agents, asked for a repair" : "lightsout's private check, a program you can't see, asked for a repair"}. Its output is below. Fix what it names, commit, and end with the same JSON result as before.

${output.slice(-20_000)}`;

export const privateStopReason = (v: { kind: "repair" | "refused"; last: string; source?: VerdictSource }) => {
  const source = v.source ?? "private check";
  return v.kind === "refused" ? `${source} refused: ${v.last}` : `${source} still asks for a repair after the repair round: ${v.last}`;
};
