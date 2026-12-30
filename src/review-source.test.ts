// Acceptance tests: a reviewer's non-approving verdict is reported as the review, not as the private check.
// Not covered: the wording beyond naming the source, image/evidence reviewers, the unit signatures of
// privateStopReason/privateRepairPrompt, and review notes being truncated.
import { expect, test } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "./git.ts";
import { Target } from "./config.ts";
import { advance, start, type Deps } from "./run.ts";
import { loadTask } from "./intake.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-source-"));
const response = (data: object) => ({ ok: true, reason: "", costUsd: 0.1, text: JSON.stringify(data), stdout: "{}", stderr: "" });

const script = (code: string) => { const f = join(tmp(), "check.cjs"); writeFileSync(f, code); return `node "${f}"`; };

function fixture(opts: { review?: object[]; privateCheck?: string }) {
  const path = tmp(), home = tmp();
  git(path, ["init", "-q", "-b", "main"]);
  git(path, ["config", "user.name", "test"]);
  git(path, ["config", "user.email", "test@example.org"]);
  git(path, ["commit", "-q", "--allow-empty", "-m", "start"]);
  const target = Target.parse({ path, intake: "github", delivery: "pr", merge: true, notify: [],
    sealed: { run: "node {files}", mutants: 0 }, github: { issues: [14] },
    ...(opts.privateCheck ? { privateCheck: opts.privateCheck } : {}),
    ...(opts.review ? { reviews: [{ name: "Code", instructions: "Check standards and spec" }] } : {}) });
  const verdicts = [...(opts.review ?? [])];
  const prompts: string[] = [];
  let builds = 0;
  const deps: Deps = {
    load: (_, ref) => ({ ...loadTask("text", "A drop", path), source: "github:" + ref }),
    blockers: () => [],
    agent: o => {
      if (o.prompt.includes("Check standards and spec")) return response(verdicts.length > 1 ? verdicts.shift()! : verdicts[0] ?? {});
      if (o.prompt.includes("Write acceptance tests")) {
        writeFileSync(join(o.cwd, "sealed.test.cjs"), 'if(!require("fs").existsSync("drop"))process.exit(1)');
        return response({ files: ["sealed.test.cjs"] });
      }
      prompts.push(o.prompt);
      writeFileSync(join(o.cwd, "drop"), String(++builds));
      return { ...response({ summary: "done", assumptions: [] }), sessionId: "builder" };
    },
    gate: () => ({ ok: true, output: "", costUsd: 0, reason: "" }),
    deliver: () => "https://github.com/test/example/pull/99",
    merge: () => {}, post: () => "1", comments: () => [], ping: async () => [], issues: () => [], issueState: () => "CLOSED",
  };
  const run = () => advance(start("studio", target, "14", home, deps), target, home, deps);
  return { run, prompts };
}

test("an inconclusive reviewer stops with a reason naming the review, not the private check", () => {
  const f = fixture({ review: [{ verdict: "inconclusive", notes: "no evidence of the timing" }] });
  const r = f.run();
  expect(r.state).toBe("stopped");
  expect(r.reason).toContain("no evidence of the timing");
  expect(r.reason).toMatch(/review/i);
  expect(r.reason).not.toMatch(/private check/i);
});

test("a reviewer that keeps asking for repair stops naming the review", () => {
  const f = fixture({ review: [{ verdict: "repair", notes: "off by one in the loop" }] });
  const r = f.run();
  expect(r.state).toBe("stopped");
  expect(r.reason).toContain("off by one in the loop");
  expect(r.reason).toMatch(/review/i);
  expect(r.reason).not.toMatch(/private check/i);
});

test("the repair prompt after a review repair does not blame a private check", () => {
  const f = fixture({ review: [{ verdict: "repair", notes: "off by one in the loop" }, { verdict: "approve", notes: "fixed" }] });
  f.run();
  const repair = f.prompts.find(p => p.includes("off by one in the loop"));
  expect(repair).toBeDefined();
  expect(repair).not.toMatch(/private check/i);
  expect(repair).toMatch(/review/i);
});

test("control: a real private check that refuses is still reported as the private check", () => {
  const f = fixture({ privateCheck: script("console.log('nope');process.exit(2)") });
  const r = f.run();
  expect(r.state).toBe("stopped");
  expect(r.reason).toContain("private check refused");
});

test("control: a real private check asking for repair keeps the private-check repair prompt", () => {
  const f = fixture({ privateCheck: script("console.log('needs work');process.exit(1)") });
  const r = f.run();
  expect(r.reason).toContain("private check still asks for a repair");
  expect(f.prompts.some(p => p.includes("private check, a program you can't see"))).toBe(true);
});
