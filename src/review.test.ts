import { expect, test } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "./git.ts";
import { Target } from "./config.ts";
import { advance, start, type Deps } from "./run.ts";
import { loadTask } from "./intake.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-review-"));
const response = (data: object) => ({ ok: true, reason: "", costUsd: 0.1, text: JSON.stringify(data), stdout: "{}", stderr: "" });
const approval = { verdict: "approve", notes: "observable change" };
function fixture(verdicts: object[]) {
  const path = tmp(), home = tmp();
  git(path, ["init", "-q", "-b", "main"]);
  git(path, ["config", "user.name", "test"]);
  git(path, ["config", "user.email", "test@example.org"]);
  git(path, ["commit", "-q", "--allow-empty", "-m", "start"]);
  const capture = join(home, "capture.cjs");
  writeFileSync(capture, `const fs=require('fs'), dir=process.env.LIGHTSOUT_EVIDENCE;
    const images = ['one.png'];
    images.forEach(f=>fs.writeFileSync(dir+'/'+f,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64')));
    fs.writeFileSync(dir+'/manifest.json',JSON.stringify({images,description:'timed frames'}));`);
  const target = Target.parse({ path, intake: "github", delivery: "pr", merge: true, notify: [],
    sealed: { run: "node {files}", mutants: 0 }, github: { issues:[14] },
    privateCheck: `node "${capture}"`,
    reviews: [{name:"Code", instructions:"Check standards and spec"},
      {name:"Output", instructions:"Check appearance", evidence:{context:"manifest.json",images:["one.png"]}}] });
  const calls: string[] = [];
  let builds = 0, body = "", blocked: number[] = [];
  const deps: Deps = {
    load: (_, ref) => ({...loadTask("text", "A drop", path), source: "github:" + ref}),
    blockers: () => blocked,
    agent: o => {
      if (o.images || o.prompt.includes("Check standards and spec")) {
        expect(o.prompt).toContain("3000 characters");
      }
      if (o.images) {
        expect(o.resume).toBeUndefined();
        expect(o.images).toHaveLength(1);
        expect(o.prompt).toContain("timed frames");
        calls.push("visual");
        return response(verdicts.shift() ?? {});
      }
      if (o.prompt.includes("Check standards and spec")) {
        expect(o.resume).toBeUndefined();
        calls.push("code");
        return response({verdict:"approve", notes:"clear"});
      }
      if (o.prompt.includes("Write acceptance tests")) {
        writeFileSync(join(o.cwd,"sealed.test.cjs"), 'if(!require("fs").existsSync("drop"))process.exit(1)');
        return response({files:["sealed.test.cjs"]});
      }
      writeFileSync(join(o.cwd,"drop"), String(++builds));
      calls.push("build");
      return {...response({summary:"done", assumptions:[]}), sessionId:"builder"};
    },
    gate: () => ({ok:true, output:"", costUsd:0, reason:""}),
    deliver: o => { calls.push("deliver"); body = o.body; return "https://github.com/test/example/pull/99"; },
    merge: () => { calls.push("merge"); }, post: () => "1", comments: () => [], ping: async () => [], issues: () => [], issueState: () => "CLOSED"
  };
  const run = (ref="14") => advance(start("studio",target,ref,home,deps),target,home,deps);
  return { run, calls, target, deps, capture, body: () => body, block: () => { blocked = [13]; } };
}

test("the delivered revision has a code review and a separate image review, repeated on repair", () => {
  const f = fixture([{verdict:"repair", notes:"jumps"}, approval]);
  const result = f.run();
  expect(result.reason).toBeUndefined();
  expect(f.calls).toEqual(["build","code","visual","build","code","visual","deliver","merge"]);
  expect(f.body()).toContain(approval.notes);
  expect(result.review?.head).toBe(result.head);
});

test("invalid visual result stops before delivery", () => {
  const f = fixture([{ verdict:"approve" }]);
  expect(f.run().state).toBe("stopped");
  expect(f.calls).toEqual(["build","code","visual"]);
});

test("missing captures cannot pass", () => {
  const f = fixture([approval]);
  writeFileSync(f.capture,"");
  expect(f.run().state).toBe("stopped");
  expect(f.calls).not.toContain("deliver");
});

test("milestones and GitHub dependencies are checked even on a direct run", () => {
  const f = fixture([]);
  expect(() => f.run("21")).toThrow(/allowed/);
  f.block();
  expect(() => f.run()).toThrow(/#13/);
  expect(f.calls).toEqual([]);
});

test("a text-only reviewer works without a private check or images", () => {
  const f = fixture([]);
  f.target.reviews = [{ name: "Standards", instructions: "Check standards and spec" }];
  f.target.privateCheck = undefined;
  expect(f.run().merged).toBe(true);
  expect(f.calls).toEqual(["build","code","deliver","merge"]);
});

test("a dependency added after delivery prevents merge", () => {
  const f = fixture([approval]);
  const deliver = f.deps.deliver;
  f.deps.deliver = o => { f.block(); return deliver(o); };
  expect(f.run().mergeError).toContain("#13");
  expect(f.calls).not.toContain("merge");
});

test("a reviewer cannot approve a different revision", () => {
  const f = fixture([approval]);
  const inner = f.deps.agent;
  f.deps.agent = o => {
    const result = inner(o);
    if (o.images) writeFileSync(join(o.cwd, "changed"), "unexpected");
    return result;
  };
  expect(f.run().reason).toContain("checkout changed");
  expect(f.calls).not.toContain("deliver");
});

test("an untracked leftover from earlier steps does not make the review refuse", () => {
  const f = fixture([approval]);
  writeFileSync(f.capture, `const fs=require('fs'), dir=process.env.LIGHTSOUT_EVIDENCE;
    fs.writeFileSync(process.cwd()+'/leftover.tsbuildinfo','x');
    fs.writeFileSync(dir+'/one.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64'));
    fs.writeFileSync(dir+'/manifest.json',JSON.stringify({images:['one.png'],description:'timed frames'}));`);
  const result = f.run();
  expect(result.reason).toBeUndefined();
  expect(f.calls).toContain("deliver");
});

test("an inconclusive reviewer stops the Task naming the review, not the private check", () => {
  const f = fixture([{ verdict: "inconclusive", notes: "no evidence" }]);
  const result = f.run();
  expect(result.state).toBe("stopped");
  expect(result.reason).toContain("review refused: ### Output");
  expect(result.reason).not.toContain("private check");
});
