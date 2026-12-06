import { expect, test } from "vitest";
import { scheduleArgs, unscheduleArgs } from "./schedule.ts";

test("scheduleArgs quotes paths with spaces and logs to ~/.lightsout", () => {
  const args = scheduleArgs("demo", 10, "C:\\my repo\\src\\cli.ts", "C:\\Program Files\\node.exe", "C:\\Users\\a b");
  expect(args.slice(0, 9)).toEqual(["/Create", "/F", "/TN", "lightsout-watch-demo", "/SC", "MINUTE", "/MO", "10", "/TR"]);
  expect(args[9]).toBe(
    'cmd /c ""C:\\Program Files\\node.exe" "C:\\my repo\\src\\cli.ts" watch demo --once >> "C:\\Users\\a b\\.lightsout\\watch-demo.log" 2>&1"',
  );
});

test("unscheduleArgs deletes the named task", () => {
  expect(unscheduleArgs("demo")).toEqual(["/Delete", "/F", "/TN", "lightsout-watch-demo"]);
});
