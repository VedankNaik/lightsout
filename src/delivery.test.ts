import { expect, test } from "vitest";
import { prBody } from "./delivery.ts";

test("prBody has summary, assumptions table and collapsed gate output", () => {
  const body = prBody("Did it.", [{ point: "a|b", assumed: "x", why: "y", risk: "high" }], "ok\n```\n");
  expect(body).toContain("Did it.");
  expect(body).toContain("| Point | Assumed | Why | Risk |");
  expect(body).toContain("| a\\|b | x | y | high |");
  expect(body).toMatch(/<details>\n<summary>Gate output<\/summary>\n\n````\nok\n```\n````\n\n<\/details>/);
});

test("prBody with no assumptions says so", () => {
  expect(prBody("s", [], "out")).toContain("None.");
});
