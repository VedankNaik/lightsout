import { expect, test } from "vitest";
import { agentArgs, agentInput, readOutput } from "./agent.ts";

const o = { model: "m", maxTurns: 5, maxBudgetUsd: 1 };

test("image reviewers get the attached evidence over stdin and no tools", () => {
  const images = ["YWJj", "ZGVm"];
  expect(agentArgs({ ...o, images }).slice(-4)).toEqual(["--input-format", "stream-json", "--tools", ""]);
  const {message} = JSON.parse(agentInput("inspect", images));
  expect(message.role).toBe("user");
  expect(message.content[0]).toEqual({type:"text", text:"inspect"});
  expect(message.content.slice(1).map((item: {source:{data:string}}) => item.source.data)).toEqual(images);
  expect(agentInput("build")).toBe("build");
});

test.each([
  ["normal", o],
  ["plan", { ...o, plan: true }],
  ["resume", { ...o, resume: "sess" }],
])("%s call isolates the agent from the user's setup", (_, opts) => {
  const args = agentArgs(opts);
  expect(args).toContain("--strict-mcp-config");
  expect(args).toEqual(expect.arrayContaining(["--setting-sources", "project,local"]));
  expect(args[args.indexOf("--settings") + 1]).toBe('{"crossSessionInbound":"refuse"}');
  const i = args.indexOf("--disallowedTools");
  expect(args.slice(i + 1, i + 5)).toEqual(["Bash(git push:*)", "Bash(gh:*)", "SendMessage", "ListAgents"]);
});

test("plan and resume still differ", () => {
  expect(agentArgs({ ...o, plan: true })).toContain("plan");
  expect(agentArgs({ ...o, resume: "sess" })).toEqual(expect.arrayContaining(["--resume", "sess"]));
});

test("--json-schema only when given a schema", () => {
  expect(agentArgs(o)).not.toContain("--json-schema");
  const schema = { type: "object" };
  const args = agentArgs({ ...o, jsonSchema: schema });
  expect(args[args.indexOf("--json-schema") + 1]).toBe(JSON.stringify(schema));
});

test("structured_output becomes the text; result is the fallback", () => {
  const out = (extra: object) => JSON.stringify({ is_error: false, session_id: "s", total_cost_usd: 1, ...extra });
  const obj = { summary: "x", assumptions: [] };
  expect(readOutput(out({ result: "ignored", structured_output: obj })).text).toBe(JSON.stringify(obj));
  expect(readOutput(out({ result: "plain" })).text).toBe("plain");
});

test("each plugin becomes a --plugin-dir; none by default", () => {
  expect(agentArgs(o)).not.toContain("--plugin-dir");
  const args = agentArgs({ ...o, plugins: ["/p/a", "/p/b"] });
  expect(args.filter((a, i) => args[i - 1] === "--plugin-dir")).toEqual(["/p/a", "/p/b"]);
});
