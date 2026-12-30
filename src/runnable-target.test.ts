import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadRunnableTarget, loadTarget } from "./config.ts";

function file(gate?: string[]): string {
  const f = join(mkdtempSync(join(tmpdir(), "rt-")), "t.json");
  writeFileSync(f, JSON.stringify({ path: ".", base: "main", intake: "text", instructions: "x", ...(gate ? { gate } : {}) }));
  return f;
}

describe("loadRunnableTarget", () => {
  it.each([[undefined], [[]], [["  "]]])("rejects gate %j, naming gate", (gate) => {
    expect(() => loadRunnableTarget(file(gate as string[] | undefined))).toThrow(/"gate"/);
  });
  it("accepts a gate command, and loadTarget still loads an empty gate", () => {
    expect(loadRunnableTarget(file(["pnpm test"])).gate).toEqual(["pnpm test"]);
    expect(loadTarget(file()).gate).toEqual([]);
  });
});
