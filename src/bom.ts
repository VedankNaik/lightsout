import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./git.ts";

/** Removes a leading UTF-8 BOM from every file the Run added or changed since base; agents on Windows leave them. */
export function stripBoms(cwd: string, base: string): void {
  const list = (args: string[]) => git(cwd, [...args, "-z"]).split("\0").filter(Boolean);
  const files = new Set([...list(["diff", "--name-only", "--diff-filter=d", base]), ...list(["ls-files", "--others", "--exclude-standard"])]);
  for (const f of files) {
    const bytes = readFileSync(join(cwd, f));
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) writeFileSync(join(cwd, f), bytes.subarray(3));
  }
}
