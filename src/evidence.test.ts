import { mkdirSync, mkdtempSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Target } from "./config.ts";
import { evidenceDir, githubWebUrl, screenshotSection } from "./evidence.ts";

describe("screenshots", () => {
  const base = { path: "/x" };
  it("is off unless the Target lists images", () => {
    expect(Target.parse(base).screenshots).toBeUndefined();
  });
  it("takes plain png names only", () => {
    expect(Target.safeParse({ ...base, screenshots: ["home.png"] }).success).toBe(true);
    expect(Target.safeParse({ ...base, privateCheck: "check-tool", screenshots: ["../home.png"] }).success).toBe(false);
    expect(Target.safeParse({ ...base, privateCheck: "check-tool", screenshots: ["home.png"] }).success).toBe(true);
  });
  it("reads GitHub remotes only", () => {
    expect(githubWebUrl("https://github.com/o/r.git")).toBe("https://github.com/o/r");
    expect(githubWebUrl("git@github.com:o/r.git")).toBe("https://github.com/o/r");
    expect(githubWebUrl("https://dev.azure.com/o/p/_git/r")).toBeUndefined();
  });
  it("links each image on the evidence branch", () => {
    const s = screenshotSection("https://github.com/o/r", "run1", ["home.png"]);
    expect(s).toContain("(https://github.com/o/r/blob/lightsout-evidence/run1/home.png?raw=true)");
  });
  it("finds the newest evidence folder", () => {
    const run = mkdtempSync(join(tmpdir(), "ev-"));
    const a = join(run, "review-a"), b = join(run, "review-b");
    mkdirSync(a); mkdirSync(b);
    utimesSync(a, 1000, 1000); utimesSync(b, 2000, 2000);
    expect(evidenceDir(run)).toBe(b);
  });
});

describe("non-GitHub origin", () => {
  it("never puts a remote URL in the section", () => {
    const s = screenshotSection(undefined, "run1", ["a.png"]);
    expect(s).toContain("![a.png](lightsout-evidence/run1/a.png)");
    expect(s).not.toContain("://");
  });
});
