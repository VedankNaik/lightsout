import { expect, test } from "vitest";
import { parseResult } from "./result.ts";

const ok = { summary: "did it", assumptions: [{ point: "p", assumed: "a", why: "w", risk: "low" }] };

test("a valid result parses, even inside a fence", () => {
  const r = parseResult(`Done.\n\`\`\`json\n${JSON.stringify(ok)}\n\`\`\``);
  expect(r.reason).toBe("");
  expect(r.result?.assumptions).toHaveLength(1);
});

test("a missing result is a reason to stop", () => {
  expect(parseResult(undefined).reason).toMatch(/no result/);
  expect(parseResult("all done, no JSON").reason).toMatch(/no result/);
});

test("invalid JSON or a wrong shape is a reason to stop", () => {
  expect(parseResult("{ nope }").reason).toMatch(/not valid JSON/);
  expect(parseResult(JSON.stringify({ ...ok, assumptions: [{ point: "p" }] })).reason).toMatch(/invalid result/);
});

test("a set question is a reason to stop and keeps the result", () => {
  const r = parseResult(JSON.stringify({ ...ok, question: "which db?" }));
  expect(r.reason).toBe("agent asked: which db?");
  expect(r.result?.summary).toBe("did it");
});
