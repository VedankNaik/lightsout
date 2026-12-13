import { expect, test } from "vitest";
import { prBody } from "./delivery.ts";

test("prBody has summary, assumptions table and collapsed gate output", () => {
  const body = prBody("Did it.", [{ point: "a|b", assumed: "x", why: "y", risk: "high" }], "ok\n```\n");
  expect(body).toContain("Did it.");
  expect(body).toContain("| Point | Assumed | Why | Risk |");
  expect(body).toContain("| a\\|b | x | y | high |");
  expect(body).toMatch(/<details>\n<summary>Gate output<\/summary>\n\n````\nok\n```\n````\n\n<\/details>/);
});

test("prBody keeps only the tail of a long gate output, under GitHub's 65,536 limit", () => {
  const body = prBody("s", [], `HEAD-MARKER\n${"x".repeat(100_000)}\nTests 234 passed`);
  expect(body.length).toBeLessThan(65_536);
  expect(body).not.toContain("HEAD-MARKER");
  expect(body).toContain("Tests 234 passed");
  expect(body).toContain("characters cut");
});

test("prBody with no assumptions says so", () => {
  expect(prBody("s", [], "out")).toContain("None.");
});

import { azurePrUrl, isAzureRemote, mergeArgs } from "./delivery.ts";

test("mergeArgs pins the merge to the delivered commit", () => {
  const [, merge] = mergeArgs("https://github.com/a/b/pull/1", "abc123");
  expect(merge).toEqual(expect.arrayContaining(["--match-head-commit", "abc123"]));
  expect(merge[merge.indexOf("--match-head-commit") + 1]).toBe("abc123");
});

test("isAzureRemote picks the host from the remote URL", () => {
  for (const u of ["https://dev.azure.com/org/proj/_git/repo", "https://org@dev.azure.com/org/proj/_git/repo", "git@ssh.dev.azure.com:v3/org/proj/repo", "https://org.visualstudio.com/proj/_git/repo"]) expect(isAzureRemote(u)).toBe(true);
  for (const u of ["https://github.com/a/b.git", "git@github.com:a/b.git", "https://example.com/dev.azure.com.git"]) expect(isAzureRemote(u)).toBe(false);
});

test("azurePrUrl builds the web URL from az output", () => {
  expect(azurePrUrl(JSON.stringify({ pullRequestId: 12, repository: { webUrl: "https://dev.azure.com/o/p/_git/r" } }))).toBe("https://dev.azure.com/o/p/_git/r/pullrequest/12");
});
