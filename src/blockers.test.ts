import { expect, test } from "vitest";
import { blockersOf } from "./intake.ts";

test("blockersOf reads all common formats", () => {
  expect(blockersOf("Blocked by #12, #13")).toEqual([12, 13]);
  expect(blockersOf("Blocked by #12 and #13")).toEqual([12, 13]);
  expect(blockersOf("Blocked by: #12")).toEqual([12]);
  expect(blockersOf("## Blocked by\n\n- #12\n- #13\n")).toEqual([12, 13]);
});

test("blockersOf ends a heading's list at the next heading", () => {
  expect(blockersOf("## Blocked by\n- #12\n\n## Related\n- #99\nsee #98")).toEqual([12]);
  expect(blockersOf("Fixes #5, see #6")).toEqual([]);
});
