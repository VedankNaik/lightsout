import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { appendActivity, lastActivity } from "./activity.ts";

const at = new Date(2026, 11, 13, 14, 3, 5);

test("an Activity is one timestamped line in the Target's feed", () => {
  const home = mkdtempSync(join(tmpdir(), "act-"));
  appendActivity(home, "t", "file:a.md 123-x -> build", at);
  appendActivity(home, "t", "file:a.md 123-x Edit src/foo.ts", at);
  expect(readFileSync(join(home, "activity-t.log"), "utf8")).toBe("2026-12-13 14:03:05 file:a.md 123-x -> build\n2026-12-13 14:03:05 file:a.md 123-x Edit src/foo.ts\n");
});

test("a full feed rolls over to one old file", () => {
  const home = mkdtempSync(join(tmpdir(), "act-"));
  appendActivity(home, "t", "first", at, 20);
  appendActivity(home, "t", "second", at, 20);
  appendActivity(home, "t", "third", at, 20);
  expect(readFileSync(join(home, "activity-t.log"), "utf8")).toBe("2026-12-13 14:03:05 third\n");
  expect(readFileSync(join(home, "activity-t.1.log"), "utf8")).toBe("2026-12-13 14:03:05 second\n");
  expect(existsSync(join(home, "activity-t.2.log"))).toBe(false);
});

test("a feed that can't be written never throws: it must not stop a Run", () => {
  const home = join(mkdtempSync(join(tmpdir(), "act-")), "a-file");
  writeFileSync(home, "not a folder");
  expect(() => appendActivity(home, "t", "x", at)).not.toThrow();
});

test("lastActivity is the newest line of that Run", () => {
  const home = mkdtempSync(join(tmpdir(), "act-"));
  expect(lastActivity(home, "t", "123-x")).toBeUndefined();
  appendActivity(home, "t", "file:a.md 123-x Read src/a.ts", at);
  appendActivity(home, "t", "file:a.md 123-x Bash pnpm test", new Date(2026, 11, 13, 14, 4, 0));
  appendActivity(home, "t", "file:b.md 456-y Edit src/b.ts", new Date(2026, 11, 13, 14, 5, 0));
  expect(lastActivity(home, "t", "123-x")).toEqual({ at: new Date(2026, 11, 13, 14, 4, 0), text: "Bash pnpm test" });
});
