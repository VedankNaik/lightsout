import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { Target } from "./config.ts";
import { git } from "./git.ts";

const lockfiles = [
  ["pnpm-lock.yaml", "pnpm", "pnpm install --frozen-lockfile"],
  ["package-lock.json", "npm", "npm ci"],
  ["yarn.lock", "yarn", "yarn install --frozen-lockfile"],
] as const;

function gitOr(cwd: string, args: string[], fallback: string): string {
  try {
    return git(cwd, args) || fallback;
  } catch {
    return fallback;
  }
}

/** A Target config drafted from the repo at `path`. Reads only; never writes into the repo. */
export function draftTarget(path: string): z.input<typeof Target> {
  const repo = resolve(path);
  const head = gitOr(repo, ["symbolic-ref", "refs/remotes/origin/HEAD"], "");
  const base = head ? head.replace(/^refs\/remotes\/origin\//, "") : gitOr(repo, ["branch", "--show-current"], "main");
  const origin = gitOr(repo, ["remote", "get-url", "origin"], "");
  const intake = /github\.com/i.test(origin) ? "github" : /dev\.azure\.com|visualstudio\.com/i.test(origin) ? "azure-boards" : "text";

  let setup: string[] = [];
  let gate: string[] = [];
  const pkgFile = join(repo, "package.json");
  if (existsSync(pkgFile)) {
    const lock = lockfiles.find(([file]) => existsSync(join(repo, file)));
    if (lock) setup = [lock[2]];
    const scripts = (JSON.parse(readFileSync(pkgFile, "utf8")).scripts ?? {}) as Record<string, string>;
    const pm = lock?.[1] ?? "npm";
    gate = ["typecheck", "lint", "test"].filter((s) => s in scripts).map((s) => (pm === "npm" ? `npm run ${s}` : `${pm} ${s}`)); // npm runs only built-ins like `test` without `run`
  }

  return {
    path: repo,
    base,
    intake,
    delivery: "pr",
    merge: false,
    planGate: false,
    instructions: "TODO: describe this repo and its stack.",
    setup,
    gate,
  };
}

/** Validates the draft and writes `<targetsDir>/<name>.json`; refuses to overwrite. Returns the file path and its text. */
export function initTarget(name: string, path: string, targetsDir: string): { file: string; text: string } {
  if (!/^[\w-]+$/.test(name)) throw new Error(`Target name "${name}" must be letters, digits, - or _`);
  const file = join(targetsDir, `${name}.json`);
  if (existsSync(file)) throw new Error(`${file} already exists`);
  const draft = draftTarget(path);
  const parsed = Target.safeParse(draft);
  if (!parsed.success) throw new Error(`draft is invalid:\n${z.prettifyError(parsed.error)}`);
  const text = JSON.stringify(draft, null, 2) + "\n";
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return { file, text };
}
