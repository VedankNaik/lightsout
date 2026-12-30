// Acceptance tests for: a Gate leftover (untracked, non-ignored file) in the fresh checkout
// must not make every review refuse.
// Not covered: ignored files, reviewer behaviour beyond edits, the retry/repair loop, or the
// exact wording of the refusal reason (only that it blames the checkout).
import { expect, test } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "./git.ts";
import { Target } from "./config.ts";
import { advance, start, type Deps } from "./run.ts";
import { loadTask } from "./intake.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-leftover-"));
const response = (data: object) => ({ ok: true, reason: "", costUsd: 0.1, text: JSON.stringify(data), stdout: "{}", stderr: "" });

function fixture(opts: { leftover: boolean; reviewerEdits?: boolean }) {
  const path = tmp(), home = tmp();
  git(path, ["init", "-q", "-b", "main"]);
  git(path, ["config", "user.name", "test"]);
  git(path, ["config", "user.email", "test@example.org"]);
  git(path, ["commit", "-q", "--allow-empty", "-m", "start"]);
  // Writes an untracked file the repo's .gitignore does not cover, like a first-run snapshot.
  const leftover = `node -e "require('fs').writeFileSync('run.tsbuildinfo','{}')"`;
  const target = Target.parse({ path, intake: "github", delivery: "pr", merge: true, notify: [],
    sealed: { run: "node {files}", mutants: 0 }, github: { issues: [14] },
    gate: opts.leftover ? [leftover] : [],
    reviews: [{ name: "Code", instructions: "Check standards and spec" }] });
  const calls: string[] = [];
  const deps: Deps = {
    load: (_, ref) => ({ ...loadTask("text", "A drop", path), source: "github:" + ref }),
    blockers: () => [],
    agent: o => {
      if (o.prompt.includes("Check standards and spec")) {
        calls.push("review");
        if (opts.reviewerEdits) writeFileSync(join(o.cwd, "changed"), "unexpected");
        return response({ verdict: "approve", notes: "clear" });
      }
      if (o.prompt.includes("Write acceptance tests")) {
        writeFileSync(join(o.cwd, "sealed.test.cjs"), 'if(!require("fs").existsSync("drop"))process.exit(1)');
        return response({ files: ["sealed.test.cjs"] });
      }
      writeFileSync(join(o.cwd, "drop"), "1");
      return { ...response({ summary: "done", assumptions: [] }), sessionId: "builder" };
    },
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }), // the fake build-worktree Gate; the fresh checkout runs target.gate for real
    deliver: () => { calls.push("deliver"); return "https://github.com/test/example/pull/99"; },
    merge: () => { calls.push("merge"); }, post: () => "1", comments: () => [], ping: async () => [], issues: () => [], issueState: () => "CLOSED",
  };
  const run = () => advance(start("studio", target, "14", home, deps), target, home, deps);
  return { run, calls };
}

test("control: a clean checkout with an approving reviewer is delivered", () => {
  const f = fixture({ leftover: false });
  const r = f.run();
  expect(r.reason).toBeUndefined();
  expect(f.calls).toEqual(["review", "deliver", "merge"]);
});

test("an untracked file left before the first reviewer does not refuse the review", () => {
  const f = fixture({ leftover: true });
  const r = f.run();
  expect(r.reason ?? "").not.toContain("checkout changed");
  expect(r.reason).toBeUndefined();
  expect(r.review?.head).toBe(r.head);
  expect(f.calls).toEqual(["review", "deliver", "merge"]);
});

test("worst case: with a leftover present, a reviewer's own new file still refuses approval", () => {
  const f = fixture({ leftover: true, reviewerEdits: true });
  const r = f.run();
  expect(r.reason).toContain("checkout changed");
  expect(f.calls).not.toContain("deliver");
});
