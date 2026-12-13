import { expect, test } from "vitest";
import { scheduleArgs, unscheduleArgs } from "./schedule.ts";

test("scheduleArgs runs headless, quotes paths with spaces and keeps no handle on the Activity feed", () => {
  const args = scheduleArgs("demo", 10, "C:\\my repo\\src\\cli.ts", "C:\\Program Files\\node.exe");
  expect(args.slice(0, 9)).toEqual(["/Create", "/F", "/TN", "lightsout-watch-demo", "/SC", "MINUTE", "/MO", "10", "/TR"]);
  // No redirect: cmd's `2>>` into the feed held the file and every append from the round failed with EBUSY.
  expect(args[9]).toBe('conhost.exe --headless "C:\\Program Files\\node.exe" "C:\\my repo\\src\\cli.ts" watch demo --once');
});

test("unscheduleArgs deletes the named task", () => {
  expect(unscheduleArgs("demo")).toEqual(["/Delete", "/F", "/TN", "lightsout-watch-demo"]);
});
