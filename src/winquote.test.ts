import { expect, test } from "vitest";
import { winQuote } from "./intake.ts";

test("winQuote leaves no % in the argument", () => {
  const q = winQuote('Fix %LIGHTSOUT_TELEGRAM_TOKEN% and 50% "x"\nnext');
  expect(q).not.toContain("%");
  expect(q).toBe(`"Fix  percentLIGHTSOUT_TELEGRAM_TOKEN percent and 50 percent 'x' next"`);
});
