import { expect, test } from "vitest";
import { agentEnvFor } from "./git.ts";
import { runCommands } from "./gate.ts";
import { Target } from "./config.ts";

const show = (name: string) => `node -e "console.log('v=' + process.env.${name})"`;

test("passEnv is empty by default", () => {
  expect(Target.parse({ path: "/r" }).passEnv).toEqual([]);
});

test("default list keeps PATH and the Claude sign-in, drops other variables and tokens", () => {
  process.env.LO_OTHER_SECRET = "s";
  process.env.ANTHROPIC_API_KEY = "k";
  process.env.GH_TOKEN = "t";
  const env = agentEnvFor();
  expect(Object.keys(env).some((k) => k.toUpperCase() === "PATH")).toBe(true);
  expect(env.ANTHROPIC_API_KEY).toBe("k");
  expect(env.LO_OTHER_SECRET).toBeUndefined();
  expect(env.GH_TOKEN).toBeUndefined();
  expect(agentEnvFor(["lo_other_secret"]).LO_OTHER_SECRET).toBe("s");
});

test("setup and Gate commands see a named variable and not an unnamed one", () => {
  process.env.LO_NAMED = "yes";
  process.env.LO_UNNAMED = "no";
  const r = runCommands(process.cwd(), [show("LO_NAMED"), show("LO_UNNAMED")], { passEnv: ["LO_NAMED"] });
  expect(r.output).toContain("v=yes");
  expect(r.output).toContain("v=undefined");
  expect(r.output).not.toContain("v=no");
});
