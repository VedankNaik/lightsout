import { expect, test } from "vitest";
import { agentArgs } from "./agent.ts";

const o = { model: "m", maxTurns: 5, maxBudgetUsd: 1 };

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
  expect(args.slice(i + 1, i + 4)).toEqual(["Bash(git push:*)", "SendMessage", "ListAgents"]);
});

test("plan and resume still differ", () => {
  expect(agentArgs({ ...o, plan: true })).toContain("plan");
  expect(agentArgs({ ...o, resume: "sess" })).toEqual(expect.arrayContaining(["--resume", "sess"]));
});
