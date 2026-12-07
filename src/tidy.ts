import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, gitEnv } from "./git.ts";

/** The file's bytes at base, or null when it did not exist there. */
function atBase(cwd: string, base: string, f: string): Buffer | null {
  try {
    return execFileSync("git", ["show", `${base}:${f}`], { cwd, env: gitEnv, stdio: "pipe", maxBuffer: 1 << 30 });
  } catch {
    return null;
  }
}

/**
 * Cleans every file the Run added or changed since base; agents on Windows leave two kinds of damage:
 * a leading UTF-8 BOM (removed), and CRLF line endings in a file that was LF-only text at base (converted back to LF).
 * Files that were CRLF or binary at base, and new files, keep their line endings.
 */
export function tidyFiles(cwd: string, base: string): void {
  const list = (args: string[]) => git(cwd, [...args, "-z"]).split("\0").filter(Boolean);
  const files = new Set([...list(["diff", "--name-only", "--diff-filter=d", base]), ...list(["ls-files", "--others", "--exclude-standard"])]);
  for (const f of files) {
    let bytes = readFileSync(join(cwd, f));
    const before = bytes;
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bytes = bytes.subarray(3);
    const old = atBase(cwd, base, f);
    if (old && !old.includes(0) && !old.includes("\r\n")) bytes = Buffer.from(bytes.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
    if (bytes !== before) writeFileSync(join(cwd, f), bytes);
  }
}
