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

import { htmlToText, parseWorkItem, workItemOf } from "./intake.ts";

test("htmlToText: tags, lists, entities", () => {
  expect(htmlToText("<div>Add &amp; fix<br>now</div><ul><li>a</li><li>b&nbsp;c</li></ul>")).toBe("Add & fix\nnow\n- a\n- b c");
});

test("parseWorkItem: title, description plus acceptance criteria, source", () => {
  const json = JSON.stringify({ id: 7, fields: { "System.Title": "Login", "System.Description": "<p>Do it</p>", "Microsoft.VSTS.Common.AcceptanceCriteria": "<ul><li>works</li></ul>" } });
  const t = parseWorkItem(json, "7");
  expect(t).toMatchObject({ title: "Login", source: "azure-boards:7" });
  expect(t.body).toBe("# Login\n\nDo it\n\n- works");
  expect(workItemOf(t)).toBe("7");
  expect(parseWorkItem(JSON.stringify({ fields: { "System.Title": "T" } }), "8").body).toBe("# T");
});

test("azure-boards: rejects a non-digit id without calling az", () => {
  expect(() => loadTask("azure-boards", "abc", ".")).toThrow("not a work item id");
});

test("outcome comment text per outcome", () => {
  expect(outcomeComment({ outcome: "committed", reason: "", branch: "b1" })).toBe("lightsout committed the work on branch `b1`.");
  expect(outcomeComment({ outcome: "no-changes", reason: "", branch: "b" })).toBe("lightsout finished without changing anything.");
});
