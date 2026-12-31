import { expect, test } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commandsSection } from "./commands.ts";
import { reviewRevision } from "./review.ts";
import { git } from "./git.ts";
import { loadTask } from "./intake.ts";
import type { TaskRecord } from "./task.ts";

const target = { setup: ["zz-install --frozen"], gate: ["zz-check", "  "], sealed: { run: "zz-test {files}" } };

test("the section lists the Target's own commands and says a failing tool is not missing dependencies", () => {
  for (const kind of ["build", "review"] as const) {
    const s = commandsSection(target, kind);
    expect(s).toContain("`zz-install --frozen`");
    expect(s).toContain("`zz-check`");
    expect(s).toContain("`zz-test {files}`");
    expect(s).toContain("not evidence that dependencies are missing");
  }
  expect(commandsSection(target, "review")).toContain("Setup has already run in this checkout");
});

test("the review prompt contains the commands it was given", () => {
  const cwd = mkdtempSync(join(tmpdir(), "lightsout-cmds-"));
  git(cwd, ["init", "-q", "-b", "main"]);
  git(cwd, ["config", "user.name", "t"]);
  git(cwd, ["config", "user.email", "t@example.org"]);
  git(cwd, ["commit", "-q", "--allow-empty", "-m", "start"]);
  const head = git(cwd, ["rev-parse", "HEAD"]);
  let prompt = "";
  const rec = { task: loadTask("text", "A drop", cwd) } as unknown as TaskRecord;
  const v = reviewRevision({
    cwd, rec, base: head, head, dir: mkdtempSync(join(tmpdir(), "lightsout-cmds-")),
    reviews: [{ name: "Code", instructions: "Check" }], commands: commandsSection(target, "review"),
    agent: (o: { prompt: string }) => { prompt = o.prompt; return { ok: true, reason: "", costUsd: 0, text: JSON.stringify({ verdict: "approve", notes: "ok" }), stdout: "{}", stderr: "" }; },
    options: { cwd, prompt: "" },
  } as unknown as Parameters<typeof reviewRevision>[0]);
  expect(v.kind).toBe("accepted");
  expect(prompt).toContain("`zz-check`");
  expect(prompt).toContain("`zz-install --frozen`");
  expect(prompt).toContain("`zz-test {files}`");
});
