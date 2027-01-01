import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LockedError, withTargetLock } from "./lock.ts";

const home = () => mkdtempSync(join(tmpdir(), "lock-"));

describe("withTargetLock", () => {
  it("fails at once, naming the holder, when the Target is locked", () => {
    const h = home();
    withTargetLock("t", h, () => {
      expect(() => withTargetLock("t", h, () => 1)).toThrow(LockedError);
      expect(() => withTargetLock("t", h, () => 1)).toThrow(`pid ${process.pid}`);
      expect(withTargetLock("other", h, () => 2)).toBe(2);
    });
  });
  it("releases the lock after the work, even when it throws", () => {
    const h = home();
    expect(() => withTargetLock("t", h, () => { throw new Error("x"); })).toThrow("x");
    expect(withTargetLock("t", h, () => 3)).toBe(3);
  });
  it("takes over a lock left by a dead process", () => {
    const h = home();
    mkdirSync(join(h, "locks"));
    writeFileSync(join(h, "locks", "t.lock"), JSON.stringify({ pid: 2 ** 22 + 12345, host: hostname() }));
    expect(withTargetLock("t", h, () => 4)).toBe(4);
    expect(existsSync(join(h, "locks", "t.lock"))).toBe(false);
  });
  it("respects a lock from another host", () => {
    const h = home();
    mkdirSync(join(h, "locks"));
    writeFileSync(join(h, "locks", "t.lock"), JSON.stringify({ pid: 2 ** 22 + 12345, host: "elsewhere" }));
    expect(() => withTargetLock("t", h, () => 1)).toThrow("elsewhere");
  });
});
