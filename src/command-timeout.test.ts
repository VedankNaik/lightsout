import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import { gateWithRepairs } from "./gate.ts";

test("a Gate command that never exits stops the Gate with its name, without a repair round", () => {
  const cwd = mkdtempSync(join(tmpdir(), "gate-timeout-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"], { cwd });
    const cmd = `node -e "setTimeout(()=>{},600000)"`;
    let repairs = 0;
    const t0 = Date.now();
    const r = gateWithRepairs({ cwd, base: "HEAD", gate: [cmd], timeoutMs: 1500, rounds: 2, sessionId: "s", repair: () => { repairs++; throw new Error("no repair"); } });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("timed out");
    expect(r.reason).toContain(cmd);
    expect(repairs).toBe(0);
    expect(Date.now() - t0).toBeLessThan(20_000);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}, 30_000);
