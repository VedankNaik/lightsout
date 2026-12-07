import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { tidyFiles } from "./tidy.ts";
import { git } from "./git.ts";

const bom = Buffer.from([0xef, 0xbb, 0xbf]);

test("strips a leading BOM from changed and untracked files only", () => {
  const cwd = mkdtempSync(join(tmpdir(), "bom-"));
  git(cwd, ["init", "-q"]);
  git(cwd, ["config", "user.email", "t@t"]);
  git(cwd, ["config", "user.name", "t"]);
  writeFileSync(join(cwd, "old.ts"), Buffer.concat([bom, Buffer.from("old\r\n")]));
  writeFileSync(join(cwd, "changed.ts"), "a\n");
  git(cwd, ["add", "."]);
  git(cwd, ["commit", "-qm", "base"]);
  const base = git(cwd, ["rev-parse", "HEAD"]);

  writeFileSync(join(cwd, "changed.ts"), Buffer.concat([bom, Buffer.from("b\r\nc")]));
  mkdirSync(join(cwd, "sub dir"));
  writeFileSync(join(cwd, "sub dir", "new.ts"), Buffer.concat([bom, Buffer.from("n\n")]));
  writeFileSync(join(cwd, "plain.ts"), "p\n");

  tidyFiles(cwd, base);

  expect(readFileSync(join(cwd, "changed.ts"), "utf8")).toBe("b\nc"); // changed.ts was LF at base, so its CRLF goes too
  expect(readFileSync(join(cwd, "sub dir", "new.ts"), "utf8")).toBe("n\n");
  expect(readFileSync(join(cwd, "plain.ts"), "utf8")).toBe("p\n");
  expect(readFileSync(join(cwd, "old.ts")).subarray(0, 3)).toEqual(bom); // untouched by the Run
});

test("converts CRLF back to LF only in files that were LF-only text at base", () => {
  const cwd = mkdtempSync(join(tmpdir(), "tidy-"));
  git(cwd, ["init", "-q"]);
  git(cwd, ["config", "user.email", "t@t"]);
  git(cwd, ["config", "user.name", "t"]);
  writeFileSync(join(cwd, "lf.ts"), "a\nb\n");
  writeFileSync(join(cwd, "crlf.ts"), "a\r\nb\r\n");
  writeFileSync(join(cwd, "bin.dat"), Buffer.from([0, 1, 0x0d, 0x0a, 2]));
  git(cwd, ["add", "."]);
  git(cwd, ["commit", "-qm", "base"]);
  const base = git(cwd, ["rev-parse", "HEAD"]);

  writeFileSync(join(cwd, "lf.ts"), Buffer.concat([bom, Buffer.from("a\r\nb\r\nc\r\n")]));
  writeFileSync(join(cwd, "crlf.ts"), "a\r\nb\r\nc\r\n");
  writeFileSync(join(cwd, "bin.dat"), Buffer.from([0, 1, 0x0d, 0x0a, 3]));
  writeFileSync(join(cwd, "new.ts"), "n\r\n");

  tidyFiles(cwd, base);

  expect(readFileSync(join(cwd, "lf.ts"), "utf8")).toBe("a\nb\nc\n"); // CRLF undone and BOM stripped
  expect(readFileSync(join(cwd, "crlf.ts"), "utf8")).toBe("a\r\nb\r\nc\r\n");
  expect(readFileSync(join(cwd, "bin.dat"))).toEqual(Buffer.from([0, 1, 0x0d, 0x0a, 3]));
  expect(readFileSync(join(cwd, "new.ts"), "utf8")).toBe("n\r\n");
});
