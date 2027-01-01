import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { killCommand, readEvent, STALL_EXIT, TIMEOUT_EXIT } from "./agent-runner.ts";

const runner = fileURLToPath(new URL("./agent-runner.ts", import.meta.url));

test("killCommand kills the tree per platform", () => {
  expect(killCommand("win32", 42)).toEqual({ command: "taskkill", args: ["/T", "/F", "/PID", "42"] });
  expect(killCommand("linux", 42)).toEqual({ signalGroup: -42 });
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("the wrapper kills a timed-out agent's children and exits 124", () => {
  const dir = mkdtempSync(join(tmpdir(), "runner-"));
  const pidFile = join(dir, "pid");
  const fake = join(dir, "claude.js");
  // Fake claude: starts a long-running child, records its pid, then sleeps.
  writeFileSync(
    fake,
    `const { spawn } = require("node:child_process");
const c = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
require("node:fs").writeFileSync(process.argv[2], String(c.pid));
setTimeout(() => {}, 60000);`,
  );
  const r = spawnSync(process.execPath, [runner, "1500", process.execPath, fake, pidFile], { encoding: "utf8", timeout: 20_000 });
  expect(r.status).toBe(TIMEOUT_EXIT);
  expect(existsSync(pidFile)).toBe(true);
  expect(alive(Number(readFileSync(pidFile, "utf8")))).toBe(false);
});

const assistant = (...content: object[]) => JSON.stringify({ type: "assistant", message: { content } });
const use = (name: string, input: object) => ({ type: "tool_use", name, input });

test("readEvent turns each tool call into a short Activity and keeps the result event", () => {
  const cwd = join("D:", "w", "t");
  const read = assistant(use("Read", { file_path: join(cwd, "src", "a.ts") }), { type: "text", text: "prose" }, use("Bash", { command: "pnpm test\necho done" }));
  expect(readEvent(read, cwd)).toEqual({ tools: ["Read src/a.ts", "Bash pnpm test"] });
  expect(readEvent(assistant(use("Grep", { pattern: "foo" }), use("TodoWrite", { todos: [] }), use("StructuredOutput", { c: 1 })), cwd)).toEqual({ tools: ["Grep foo", "TodoWrite"] });
  expect(readEvent(assistant(use("Bash", { command: "x".repeat(200) })), cwd).tools[0]).toHaveLength("Bash ".length + 100);
  const result = JSON.stringify({ type: "result", is_error: false, result: "ok" });
  expect(readEvent(result, cwd)).toEqual({ tools: [], result });
  expect(readEvent('{"type":"system"}', cwd)).toEqual({ tools: [] });
  expect(readEvent("not json", cwd)).toEqual({ tools: [] });
});

test("the wrapper feeds tool calls to the Activity feed, prints only the result event and exits with the agent's code", () => {
  const home = mkdtempSync(join(tmpdir(), "runner-"));
  const result = JSON.stringify({ type: "result", is_error: false, result: "done" });
  const out = [assistant(use("Edit", { file_path: "src/b.ts" })), '{"type":"user"}', result, ""].join("\n");
  const fake = `process.stdin.resume(); process.stdin.on("end", () => { process.stdout.write(${JSON.stringify(out)}); process.exitCode = 3; })`;
  const r = spawnSync(process.execPath, [runner, "20000", "--feed", home, "t", "file:a.md 1-x", process.execPath, "-e", fake], { input: "prompt", encoding: "utf8" });
  expect(r.stdout).toBe(result);
  expect(r.status).toBe(3);
  expect(readFileSync(join(home, "activity-t.log"), "utf8")).toMatch(/^\S+ \S+ file:a\.md 1-x Edit src\/b\.ts\n$/);
});

const runFake = (script: string, stall: string) => {
  const dir = mkdtempSync(join(tmpdir(), "runner-"));
  const fake = join(dir, "claude.js");
  writeFileSync(fake, script);
  return spawnSync(process.execPath, [runner, "20000", "--stall", stall, process.execPath, fake], { encoding: "utf8", timeout: 20_000 });
};

test("an agent that goes quiet is ended with the stall exit", () => {
  const r = runFake(`console.log(JSON.stringify({type:"system"})); setTimeout(() => {}, 60000);`, "800");
  expect(r.status).toBe(STALL_EXIT);
});

test("a wait for a tool result is not quiet", () => {
  const r = runFake(
    `console.log(JSON.stringify({type:"assistant",message:{content:[{type:"tool_use",id:"t1",name:"Bash",input:{command:"slow"}}]}}));
setTimeout(() => {
  console.log(JSON.stringify({type:"user",message:{content:[{type:"tool_result",tool_use_id:"t1"}]}}));
  console.log(JSON.stringify({type:"result",result:"ok"}));
}, 2000);`,
    "600",
  );
  expect(r.status).toBe(0);
  expect(r.stdout).toContain('"result":"ok"');
});
