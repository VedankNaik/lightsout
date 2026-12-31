import { expect, test } from "vitest";
import { agentEnvFor } from "./git.ts";
import { runCommands } from "./gate.ts";
import { Target } from "./config.ts";

const show = (name: string) => `node -e "console.log('v=' + process.env.${name})"`;

test("passEnv is optional", () => {
  expect(Target.parse({ path: "/r" }).passEnv).toBeUndefined();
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

test("the agent wrapper hands claude only the default list and the named variables", async () => {
  const { spawnSync } = await import("node:child_process");
  const { PASS_ENV } = await import("./agent-runner.ts");
  // The runner prints only a result event, so look at what it forwards to a child that echoes its environment as one.
  const echo = (pass: string[]) => spawnSync(process.execPath, ["src/agent-runner.ts", "60000", process.execPath, "-e",
    "console.log(JSON.stringify({type:'result',result:JSON.stringify({a:process.env.LO_NAMED,b:process.env.LO_UNNAMED})}))"], {
    encoding: "utf8", env: { ...process.env, [PASS_ENV]: JSON.stringify(pass) },
  });
  process.env.LO_NAMED = "yes";
  process.env.LO_UNNAMED = "no";
  expect(JSON.parse(JSON.parse(echo(["LO_NAMED"]).stdout).result)).toEqual({ a: "yes" });
  expect(JSON.parse(JSON.parse(echo([]).stdout).result)).toEqual({});
});
