import { expect, test } from "vitest";
import { checksPassed, freshSentence } from "./run.ts";
import type { Target } from "./config.ts";

const t = (o: Partial<Target>) => ({ gate: ["npm test"], setup: [], ...o }) as Target;

test("no sealed tests: nothing claims they passed", () => {
  expect(freshSentence(t({}), false)).not.toContain("sealed");
  expect(checksPassed(t({}), false, "on the retry")).not.toContain("sealed");
});
test("sealed tests: still claimed", () => {
  expect(freshSentence(t({}), true)).toContain("Gate and sealed tests also passed in a clean checkout");
  expect(checksPassed(t({}), true, "on the retry")).toBe("The Gate and sealed tests passed on the retry");
});
test("setup and private check only when configured", () => {
  expect(freshSentence(t({}), false)).not.toContain("setup");
  expect(freshSentence(t({ setup: ["npm i"], privateCheck: "x" }), false)).toContain("(setup run again there), and the private check accepted");
  expect(freshSentence(t({}), false)).not.toContain("private");
});
