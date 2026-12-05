import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { issueOf, loadTask, outcomeComment } from "./intake.ts";

test("text: the argument is the body, its first line the title", () => {
  const t = loadTask("text", "Add a button\nmore detail", ".");
  expect(t).toMatchObject({ title: "Add a button", body: "Add a button\nmore detail", source: "text" });
});

test("file: title from the first # heading, else the file name", () => {
  const dir = mkdtempSync(join(tmpdir(), "lightsout-intake-"));
  const a = join(dir, "a.md");
  const b = join(dir, "b.md");
  writeFileSync(a, "intro\n# Do the thing  \nbody\n");
  writeFileSync(b, "no heading\n");
  expect(loadTask("file", a, ".").title).toBe("Do the thing");
  expect(loadTask("file", b, ".").title).toBe("b.md");
  expect(loadTask("file", a, ".").body).toContain("body");
});

test("github: rejects a ref that is not an issue number, without calling gh", () => {
  expect(() => loadTask("github", "abc", ".")).toThrow("not an issue number");
  expect(issueOf({ id: "issue-42", title: "t", body: "", source: "github:42" })).toBe("42");
  expect(issueOf({ id: "text", title: "t", body: "", source: "text" })).toBeUndefined();
});

test("outcome comment: PR link, or the stop reason with the question", () => {
  expect(outcomeComment({ outcome: "committed", reason: "", pr: "https://x/pr/1", branch: "b" })).toContain("https://x/pr/1");
  expect(outcomeComment({ outcome: "stopped", reason: "agent asked: which db?", branch: "b" })).toBe("lightsout stopped: agent asked: which db?");
  expect(outcomeComment({ outcome: "failed", reason: "gate failed", branch: "b" })).toContain("gate failed");
});
