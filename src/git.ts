import { execFileSync } from "node:child_process";

// Git for Windows defaults to core.autocrlf=true, and CRLF worktrees fail LF linters.
export const gitEnv = {
  ...process.env,
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "core.autocrlf",
  GIT_CONFIG_VALUE_0: "false",
};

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
