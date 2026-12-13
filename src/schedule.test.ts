import { expect, test } from "vitest";
import { scheduleArgs, unscheduleArgs } from "./schedule.ts";

test("scheduleArgs runs headless, quotes paths with spaces and sends errors to the Activity feed", () => {
  const args = scheduleArgs("demo", 10, "C:\\my repo\\src\\cli.ts", "C:\\Program Files\\node.exe", "C:\\Users\\a b");
  expect(args.slice(0, 9)).toEqual(["/Create", "/F", "/TN", "lightsout-watch-demo", "/SC", "MINUTE", "/MO", "10", "/TR"]);
  expect(args[9]).toBe(
    'conhost.exe --headless cmd /c ""C:\\Program Files\\node.exe" "C:\\my repo\\src\\cli.ts" watch demo --once >nul 2>> "C:\\Users\\a b\\.lightsout\\activity-demo.log""',
  );
});

test("unscheduleArgs deletes the named task", () => {
  expect(unscheduleArgs("demo")).toEqual(["/Delete", "/F", "/TN", "lightsout-watch-demo"]);
});
