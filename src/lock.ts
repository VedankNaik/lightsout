import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";

export class LockedError extends Error {}

type Holder = { pid: number; host: string };

const readHolder = (file: string): Holder | undefined => {
  try {
    const h = JSON.parse(readFileSync(file, "utf8"));
    return typeof h?.pid === "number" && typeof h?.host === "string" ? h : undefined;
  } catch {
    return undefined;
  }
};

/** A holder from this host whose process is gone. A holder from another host is never stale: it can't be checked. An unreadable lock file is a writer caught mid-write, so not stale either. */
function dead(h: Holder | undefined): boolean {
  if (!h || h.host !== hostname()) return false;
  try {
    process.kill(h.pid, 0);
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ESRCH";
  }
}

/** Run `fn` holding the Target's lock (`<home>/locks/<target>.lock`, with this pid and host). A second caller fails at once, naming the holder; it never waits. A lock left by a dead process is taken over. */
export function withTargetLock<T>(target: string, home: string, fn: () => T): T {
  const dir = join(home, "locks");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${target}.lock`);
  const mine = join(dir, `${target}.${process.pid}.${Date.now()}.tmp`);
  writeFileSync(mine, JSON.stringify({ pid: process.pid, host: hostname() } satisfies Holder));
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        linkSync(mine, file); // atomic: fails if the lock exists, and the file is complete when it appears
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
      const h = readHolder(file);
      if (!dead(h) || attempt >= 5) {
        throw new LockedError(`${target} is locked by pid ${h?.pid ?? "?"} on ${h?.host ?? "an unknown host"}; try again when it has finished`);
      }
      // Move the stale lock aside (one process wins the rename), then check it was the stale one.
      const aside = `${file}.${process.pid}.stale`;
      try { renameSync(file, aside); } catch { continue; }
      if (dead(readHolder(aside))) rmSync(aside, { force: true });
      else {
        try { linkSync(aside, file); } catch { /* someone else took the lock meanwhile */ }
        rmSync(aside, { force: true });
      }
    }
  } finally {
    rmSync(mine, { force: true });
  }
  const release = () => {
    const h = readHolder(file);
    if (h?.pid === process.pid && h.host === hostname()) rmSync(file, { force: true });
  };
  process.on("exit", release); // process.exit() skips finally
  try {
    return fn();
  } finally {
    process.off("exit", release);
    release();
  }
}
