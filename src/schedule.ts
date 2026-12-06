import { homedir } from "node:os";
import { join } from "node:path";

export const taskName = (target: string) => `lightsout-watch-${target}`;

// One watch round per fire, output appended to ~/.lightsout/watch-<target>.log. cmd /c is needed for the redirect.
// shortcut: /SC MINUTE repeats from creation, not from logon; a missed fire runs at the next one. Use XML triggers if that matters.
export function scheduleArgs(target: string, every: number, cli: string, node = process.execPath, home = homedir()): string[] {
  const log = join(home, ".lightsout", `watch-${target}.log`);
  const tr = `cmd /c ""${node}" "${cli}" watch ${target} --once >> "${log}" 2>&1"`;
  return ["/Create", "/F", "/TN", taskName(target), "/SC", "MINUTE", "/MO", String(every), "/TR", tr];
}

export const unscheduleArgs = (target: string) => ["/Delete", "/F", "/TN", taskName(target)];
