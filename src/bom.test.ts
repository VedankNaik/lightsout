import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { stripBoms } from "./bom.ts";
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

  stripBoms(cwd, base);

  expect(readFileSync(join(cwd, "changed.ts"), "utf8")).toBe("b\r\nc");
  expect(readFileSync(join(cwd, "sub dir", "new.ts"), "utf8")).toBe("n\n");
  expect(readFileSync(join(cwd, "plain.ts"), "utf8")).toBe("p\n");
  expect(readFileSync(join(cwd, "old.ts")).subarray(0, 3)).toEqual(bom); // untouched by the Run
});
