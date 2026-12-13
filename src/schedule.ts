export const taskName = (target: string) => `lightsout-watch-${target}`;

// One watch round per fire, with no window: conhost --headless runs it in a console nobody sees. The round writes its own
// Activities and the CLI writes a crash to the feed too, so output is not kept. No redirect into the feed: cmd's handle
// on the file makes every append from the round fail with EBUSY.
// shortcut: /SC MINUTE repeats from creation, not from logon; a missed fire runs at the next one. Use XML triggers if that matters.
export function scheduleArgs(target: string, every: number, cli: string, node = process.execPath): string[] {
  const tr = `conhost.exe --headless "${node}" "${cli}" watch ${target} --once`;
  return ["/Create", "/F", "/TN", taskName(target), "/SC", "MINUTE", "/MO", String(every), "/TR", tr];
}

export const unscheduleArgs = (target: string) => ["/Delete", "/F", "/TN", taskName(target)];
