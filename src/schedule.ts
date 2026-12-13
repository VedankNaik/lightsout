import { homedir } from "node:os";
import { join } from "node:path";
import { activityFile } from "./activity.ts";

export const taskName = (target: string) => `lightsout-watch-${target}`;

// One watch round per fire, with no window: conhost --headless hides the console. The round writes its own Activities,
// so stdout is dropped; stderr (a crash) is appended to the Activity feed. cmd /c is needed for the redirects.
// shortcut: /SC MINUTE repeats from creation, not from logon; a missed fire runs at the next one. Use XML triggers if that matters.
export function scheduleArgs(target: string, every: number, cli: string, node = process.execPath, home = homedir()): string[] {
  const log = activityFile(join(home, ".lightsout"), target);
  const tr = `conhost.exe --headless cmd /c ""${node}" "${cli}" watch ${target} --once >nul 2>> "${log}""`;
  return ["/Create", "/F", "/TN", taskName(target), "/SC", "MINUTE", "/MO", String(every), "/TR", tr];
}

export const unscheduleArgs = (target: string) => ["/Delete", "/F", "/TN", taskName(target)];
