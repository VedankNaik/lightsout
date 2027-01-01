// Sealed acceptance tests: the agent, setup and Gate commands get only a short list of environment variables plus the
// names a Target lists in `passEnv`.
// What these tests do NOT cover: the exact default list (only PATH, the system and temp variables a build needs, and
// Claude Code's sign-in variables are checked), name case on Windows beyond the default PATH, whether a GitHub token
// named in `passEnv` is still removed, lightsout's own git/gh/az calls (they keep gitEnv), the private check and sealed
// runs, and a real claude or the real wrapper process (the wrapper's spawnSync is replaced by a fake that records its env).
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { runAgent, type AgentRun } from "./agent.ts";
import { Target, type Target as TargetType } from "./config.ts";
import { gateWithRepairs } from "./gate.ts";
import { git } from "./git.ts";
import { advance, start, type Deps } from "./run.ts";
import { loadTask } from "./intake.ts";

// Set before git.ts is first imported: agentEnv is built once, from the shell that started lightsout.
vi.hoisted(() => {
  Object.assign(process.env, {
    LO_TEST_UNLISTED: "not-on-the-list",
    AWS_SECRET_ACCESS_KEY: "aws-secret-123",
    NPM_TOKEN: "npm-token-456",
    LO_TEST_NAMED: "named-value",
    ANTHROPIC_API_KEY: "sk-ant-test",
    CLAUDE_CODE_OAUTH_TOKEN: "oauth-test",
  });
});

vi.mock("node:child_process", async (orig) => {
  const actual = await orig<typeof import("node:child_process")>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});
const fake = vi.mocked(spawnSync);
const real = (await vi.importActual<typeof import("node:child_process")>("node:child_process")).spawnSync;

const tmp = () => mkdtempSync(join(tmpdir(), "lightsout-penv-"));
const names = ["LO_TEST_UNLISTED", "AWS_SECRET_ACCESS_KEY", "NPM_TOKEN", "LO_TEST_NAMED", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "PATH"];
type Seen = Record<string, string | null>;

/** A shell command that writes which of `names` it sees (null = absent) to `out`. */
const dump = (out: string) =>
  `node -e "const e=process.env,o={};for(const n of ${JSON.stringify(names).replace(/"/g, "'")})o[n]=e[n]===undefined?null:e[n];require('fs').writeFileSync('${out.replace(/\\/g, "/")}',JSON.stringify(o))"`;
const read = (out: string) => {
  const s = JSON.parse(readFileSync(out, "utf8")) as Seen;
  return { ...s, PATH: s.PATH === null ? null : "set" };
};

/** Runs a whole Run (setup, agent, Gate) and returns what each of the three saw. */
function runAll(passEnv?: string[]) {
  const repo = tmp();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "one"]);
  const home = tmp();
  const out = tmp();
  const outFile = (n: string) => join(out, `${n}.json`);
  let agentEnv: NodeJS.ProcessEnv | undefined;
  fake.mockImplementation(((cmd: string, args: string[], opts: { env?: NodeJS.ProcessEnv }) => {
    if (String(args?.[0]).endsWith("agent-runner.ts")) {
      agentEnv = opts.env;
      return { pid: 1, output: [], signal: null, stderr: "", status: 0, stdout: JSON.stringify({ type: "result", is_error: false, result: "{}", session_id: "s1", total_cost_usd: 0.1 }) };
    }
    return (real as Function)(cmd, args, opts);
  }) as never);
  const deps: Deps = {
    agent: (o) => {
      writeFileSync(join(o.cwd, "a.txt"), "a");
      git(o.cwd, ["add", "-A"]);
      git(o.cwd, ["commit", "-q", "-m", "work"]);
      runAgent(o);
      return { ok: true, reason: "", costUsd: 0.1, sessionId: "s1", text: JSON.stringify({ summary: "did it", assumptions: [] }), stdout: "{}", stderr: "" } satisfies AgentRun;
    },
    gate: gateWithRepairs,
    deliver: () => "https://x/pr/1",
    merge: () => {},
    post: (_c, _s, _t, id) => id ?? "1",
    comments: () => [],
    ping: async () => [],
    load: (intake, ref, cwd) => loadTask(intake, ref, cwd),
    issues: () => [],
    issueState: () => "CLOSED",
    blockers: () => [],
  };
  const target = { path: repo, base: "main", intake: "text", delivery: "pr", instructions: "", planGate: false, merge: false, hold: [], notify: [], ask: { timeoutHours: 8 }, setup: [dump(outFile("setup"))], gate: [dump(outFile("gate"))], model: "m", plugins: [], caps: { maxTurns: 1, maxBudgetUsd: 100, wallMinutes: 1, repairRounds: 0 }, ...(passEnv ? { passEnv } : {}) } as unknown as TargetType;
  mkdirSync(home, { recursive: true });
  const rec = start("t", target, "Add a thing", home, deps);
  advance(rec, target, home, deps);
  const seen = (e: NodeJS.ProcessEnv | undefined) => Object.fromEntries(names.map((n) => [n, e?.[n] ?? null])) as Seen;
  return { setup: read(outFile("setup")), gate: read(outFile("gate")), agent: { ...seen(agentEnv), PATH: (agentEnv?.PATH ?? agentEnv?.Path) ? "set" : null } as Seen };
}

test("a variable that is neither on the default list nor named by the Target is absent in agent, setup and Gate commands", () => {
  const r = runAll();
  for (const who of [r.setup, r.gate, r.agent]) {
    expect(who.LO_TEST_UNLISTED).toBeNull();
    expect(who.AWS_SECRET_ACCESS_KEY).toBeNull();
    expect(who.NPM_TOKEN).toBeNull();
    expect(who.LO_TEST_NAMED).toBeNull(); // named by nobody in this Target
  }
});

test("a variable named in the Target's passEnv is present in agent, setup and Gate commands, and other unlisted ones still are not", () => {
  const r = runAll(["LO_TEST_NAMED"]);
  for (const who of [r.setup, r.gate, r.agent]) {
    expect(who.LO_TEST_NAMED).toBe("named-value");
    expect(who.LO_TEST_UNLISTED).toBeNull();
    expect(who.AWS_SECRET_ACCESS_KEY).toBeNull();
  }
});

test("control: with the default list alone, builds still run (PATH reaches node) and Claude Code's sign-in variables reach the agent", () => {
  const r = runAll();
  // setup and Gate ran at all (their files exist, read() above would have thrown) and found PATH on the default list
  expect(r.setup.PATH).toBe("set");
  expect(r.gate.PATH).toBe("set");
  expect(r.agent.PATH).toBe("set");
  expect(r.agent.ANTHROPIC_API_KEY).toBe("sk-ant-test");
  expect(r.agent.CLAUDE_CODE_OAUTH_TOKEN).toBe("oauth-test");
});

test("control: the agent still gets lightsout's own settings (no GitHub token, background tasks off)", () => {
  vi.stubEnv("GH_TOKEN", "x");
  runAll();
  vi.unstubAllEnvs();
  const seen = fake.mock.calls.map((c) => (c[2] as { env?: NodeJS.ProcessEnv })?.env).find((e) => e?.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS);
  expect(seen?.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS).toBe("1");
  expect(seen?.GH_TOKEN).toBeUndefined();
  expect(seen?.GIT_TERMINAL_PROMPT).toBe("0");
});

test("Target accepts passEnv as a list of names, empty by default, and rejects a non-list", () => {
  expect(Target.parse({ path: "/r" }).passEnv).toEqual([]);
  expect(Target.parse({ path: "/r", passEnv: ["AWS_PROFILE", "JAVA_HOME"] }).passEnv).toEqual(["AWS_PROFILE", "JAVA_HOME"]);
  expect(Target.safeParse({ path: "/r", passEnv: "AWS_PROFILE" }).success).toBe(false);
});
