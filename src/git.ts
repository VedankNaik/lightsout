import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

// One folder per process, so a test that plants a hook there cannot trip a Run in another test worker.
const noHooks = join(tmpdir(), `lightsout-no-hooks-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
mkdirSync(noHooks, { recursive: true });
process.on("exit", () => rmSync(noHooks, { recursive: true, force: true }));

// Git for Windows defaults to core.autocrlf=true, and CRLF worktrees fail LF linters.
// core.hooksPath points at an empty folder so no hook an agent planted in the shared .git/hooks runs as the user.
export const gitEnv = {
  ...process.env,
  GIT_CONFIG_COUNT: "2",
  GIT_CONFIG_KEY_0: "core.autocrlf",
  GIT_CONFIG_VALUE_0: "false",
  GIT_CONFIG_KEY_1: "core.hooksPath",
  GIT_CONFIG_VALUE_1: noHooks,
};

const noGh = join(tmpdir(), "lightsout-no-gh");
mkdirSync(noGh, { recursive: true });

const ghTokens = ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN"];

// What the agent and the Gate commands run with: no GitHub token, an empty gh config folder and no git credential helper,
// so neither `gh` nor an HTTPS push is signed in as the user. lightsout's own git/gh/az calls keep gitEnv.
export const agentEnv: NodeJS.ProcessEnv = {
  ...Object.fromEntries(Object.entries(gitEnv).filter(([k]) => !ghTokens.includes(k.toUpperCase()))),
  GH_CONFIG_DIR: noGh,
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
  GIT_CONFIG_COUNT: "3",
  GIT_CONFIG_KEY_2: "credential.helper",
  GIT_CONFIG_VALUE_2: "",
};

/**
 * A git config file's entries as git itself parses them, without `branch.*`. Pushing or deleting a branch (by lightsout,
 * another Task or a person) adds or removes those; they hold upstream tracking only and run no code. Parsed by git, not
 * by filtering text, so no line git reads differently (e.g. `[branch "x"][core]hooksPath = …`) can hide a key.
 * A config git can't read falls back to its raw text, so any change still shows.
 */
export function configWithoutBranches(path: string): string {
  try {
    return git(dirname(path), ["config", "--file", path, "--list", "-z"]).split("\0").filter((e) => e && !e.startsWith("branch.")).join("\0");
  } catch {
    return readFileSync(path, "utf8");
  }
}

/** path -> sha256 of the common git dir's `config` and every file under `hooks/`, to spot what an agent planted. */
export function gitCodeFingerprint(cwd: string): Map<string, string> {
  const common = resolve(cwd, git(cwd, ["rev-parse", "--git-common-dir"]));
  const out = new Map<string, string>();
  const add = (p: string) => out.set(p, createHash("sha256").update(readFileSync(p)).digest("hex"));
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) (e.isDirectory() ? walk : add)(join(d, e.name));
  };
  const config = join(common, "config");
  if (existsSync(config)) out.set(config, createHash("sha256").update(configWithoutBranches(config)).digest("hex"));
  if (existsSync(join(common, "hooks"))) walk(join(common, "hooks"));
  // The agent sees this path in its env, so a hook planted here would run in lightsout's own git.
  walk(noHooks);
  walk(noGh);
  return out;
}

/** The paths added, changed or removed between two fingerprints. */
export function fingerprintDiff(a: Map<string, string>, b: Map<string, string>): string[] {
  return [...new Set([...a.keys(), ...b.keys()])].filter((p) => a.get(p) !== b.get(p));
}

export function git(cwd: string, args: string[], input = ""): string {
  return execFileSync("git", args, { cwd, env: gitEnv, input, encoding: "utf8", stdio: "pipe" }).trim();
}

export function gitOk(cwd: string, args: string[]): boolean {
  try {
    git(cwd, args);
    return true;
  } catch {
    return false;
  }
}
