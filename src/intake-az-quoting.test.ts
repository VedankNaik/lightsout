// Covers: az()'s Windows quoting (stubbed execFileSync, platform forced to win32) leaves no `%` in any argument.
// Does not cover: real cmd.exe expansion, deliver()'s call into az, the non-Windows branch beyond one control,
// or the exact replacement wording (only that `%` is gone and the surrounding text survives).
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("node:child_process", () => ({ execFileSync: vi.fn(() => "") }));

import { execFileSync } from "node:child_process";
import { az } from "./intake.ts";

const stub = vi.mocked(execFileSync);
const realPlatform = Object.getOwnPropertyDescriptor(process, "platform")!;
const setPlatform = (p: string) => Object.defineProperty(process, "platform", { value: p });

beforeEach(() => stub.mockClear());
afterEach(() => Object.defineProperty(process, "platform", realPlatform));

const sentArgs = (): string[] => stub.mock.calls[0][1] as string[];

test("windows: a secret-name variable reference in a title is not left for cmd.exe to expand", () => {
  setPlatform("win32");
  az(["repos", "pr", "create", "--title", "Fix %LIGHTSOUT_TELEGRAM_TOKEN%"], ".");
  const title = sentArgs()[4];
  expect(title).not.toContain("%");
  expect(title).toContain("LIGHTSOUT_TELEGRAM_TOKEN");
  expect(title.startsWith('"Fix ')).toBe(true);
  expect(title.endsWith('"')).toBe(true);
});

test("windows: an ordinary percentage title loses every %", () => {
  setPlatform("win32");
  az(["--title", "50% faster when %TEMP% is full"], ".");
  const title = sentArgs()[1];
  expect(title).not.toContain("%");
  expect(title).toContain("50");
  expect(title).toContain("faster when");
  expect(title).toContain("is full");
});

test("windows: % combined with a double quote cannot break out of the quotes", () => {
  setPlatform("win32");
  az(["--title", 'a "%PATH%" b'], ".");
  const title = sentArgs()[1];
  expect(title).not.toContain("%");
  // only the wrapping quotes remain
  expect(title.match(/"/g)).toHaveLength(2);
  expect(title).toContain("'");
});

test("windows: every argument is cleaned, not just the title", () => {
  setPlatform("win32");
  az(["--description", "100%", "--id", "7"], ".");
  expect(sentArgs().join("")).not.toContain("%");
});

test("windows control: argument without % is only quoted, shell enabled", () => {
  setPlatform("win32");
  az(["boards", "work-item", "show", "--id", "42"], "C:/repo");
  expect(sentArgs()).toEqual(['"boards"', '"work-item"', '"show"', '"--id"', '"42"']);
  expect(stub.mock.calls[0][2]).toMatchObject({ shell: true, cwd: "C:/repo" });
});

test("windows control: existing quote and newline handling is unchanged", () => {
  setPlatform("win32");
  az(['say "hi"\nthere'], ".");
  expect(sentArgs()).toEqual([`"say 'hi' there"`]);
});

test("non-windows control: args pass through untouched, % included", () => {
  setPlatform("linux");
  az(["--title", "50% of %TEMP%"], ".");
  expect(sentArgs()).toEqual(["--title", "50% of %TEMP%"]);
});
