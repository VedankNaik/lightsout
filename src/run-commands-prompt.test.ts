// Covers: the review prompt and the build prompt contain the Target's own setup, Gate and sealed run commands,
// say setup already ran, and say a tool failing to start is not evidence of missing dependencies.
// Does not cover: the wording beyond those phrases, the repair/resume/plan/held-review prompts,
// whether the commands actually run, or how a reviewer agent behaves.
import { expect, test } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "./git.ts";
import { Target } from "./config.ts";
import { advance, start, type Deps } from "./run.ts";
import { loadTask } from "./intake.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-cmds-"));
const response = (data: object) => ({ ok: true, reason: "", costUsd: 0.1, text: JSON.stringify(data), stdout: "{}", stderr: "" });

function run(commands: { setup: string[]; gate: string[]; sealed: string }) {
  const path = tmp(), home = tmp();
  git(path, ["init", "-q", "-b", "main"]);
  git(path, ["config", "user.name", "test"]);
  git(path, ["config", "user.email", "test@example.org"]);
  git(path, ["commit", "-q", "--allow-empty", "-m", "start"]);
  const target = Target.parse({ path, intake: "github", delivery: "pr", merge: false, notify: [],
    setup: commands.setup, gate: commands.gate, sealed: { run: commands.sealed, mutants: 0 }, github: { issues: [14] },
    reviews: [{ name: "Code", instructions: "Check standards and spec" }] });
  const prompts = { build: [] as string[], review: [] as string[] };
  const deps: Deps = {
    load: (_, ref) => ({ ...loadTask("text", "A drop", path), source: "github:" + ref }),
    blockers: () => [],
    agent: o => {
      if (o.prompt.includes("Check standards and spec")) { prompts.review.push(o.prompt); return response({ verdict: "approve", notes: "clear" }); }
      if (o.prompt.includes("Write acceptance tests")) {
        writeFileSync(join(o.cwd, "sealed.test.cjs"), 'if(!require("fs").existsSync("drop"))process.exit(1)');
        return response({ files: ["sealed.test.cjs"] });
      }
      prompts.build.push(o.prompt);
      writeFileSync(join(o.cwd, "drop"), "1");
      return { ...response({ summary: "done", assumptions: [] }), sessionId: "builder" };
    },
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }),
    deliver: () => "https://github.com/test/example/pull/99",
    merge: () => {}, post: () => "1", comments: () => [], ping: async () => [], issues: () => [], issueState: () => "CLOSED",
  };
  advance(start("studio", target, "14", home, deps), target, home, deps);
  return prompts;
}

// Unusual tools and flags, so a hard-coded package manager or test tool cannot satisfy these tests.
const alpha = { setup: ['node -e "0" zq-setup-one', 'node -e "0" zq-setup-two'], gate: ['node -e "0" zq-gate-check'], sealed: "node {files} zq-sealed-run" };
const beta = { setup: ['node -e "0" yy-prepare'], gate: ['node -e "0" yy-verify', 'node -e "0" yy-lint'], sealed: "node {files} yy-accept" };

test("the review prompt lists the Target's setup, Gate and sealed commands", () => {
  const p = run(alpha).review.join("\n");
  expect(p).toContain("zq-setup-one");
  expect(p).toContain("zq-setup-two");
  expect(p).toContain("zq-gate-check");
  expect(p).toContain("zq-sealed-run");
});

test("the review prompt follows a different Target's commands, not a fixed list", () => {
  const p = run(beta).review.join("\n");
  for (const c of ["yy-prepare", "yy-verify", "yy-lint", "yy-accept"]) expect(p).toContain(c);
  expect(p).not.toContain("zq-");
});

test("the review prompt says setup already ran and a tool that will not start is not missing dependencies", () => {
  const p = run(alpha).review.join("\n").toLowerCase();
  expect(p).toMatch(/setup (has )?already (been )?run|already ran|setup (has )?(just )?run/);
  expect(p).toMatch(/failing to start|fails to start|failed to start|will not start|cannot start|not start/);
  expect(p).toMatch(/not evidence/);
  expect(p).toMatch(/dependencies/);
});

test("the build prompt lists the Target's setup, Gate and sealed commands", () => {
  const p = run(alpha).build.join("\n");
  for (const c of ["zq-setup-one", "zq-setup-two", "zq-gate-check", "zq-sealed-run"]) expect(p).toContain(c);
  const q = run(beta).build.join("\n");
  for (const c of ["yy-prepare", "yy-verify", "yy-lint"]) expect(q).toContain(c);
  expect(q).not.toContain("zq-");
});

test("the review prompt keeps the task, instructions and notes limit (control)", () => {
  const p = run(alpha).review.join("\n");
  expect(p).toContain("Check standards and spec");
  expect(p).toContain("3000 characters");
  expect(p).toContain("A drop");
});

test("a Target with no setup commands lists none and does not invent a package manager", () => {
  const p = run({ setup: [], gate: ['node -e "0" only-gate'], sealed: "node {files} only-sealed" }).review.join("\n");
  expect(p).toContain("only-gate");
  expect(p).toContain("only-sealed");
  expect(p).not.toMatch(/\b(npm|npx|pnpm|yarn|pytest|vitest)\b/);
});
