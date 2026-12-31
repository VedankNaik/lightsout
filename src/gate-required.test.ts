// Acceptance tests: the command line refuses a Target with no usable `gate` for run, resume, retry, watch and bench,
// and `init` still writes its draft but says `gate` must be filled in. They drive the real CLI (src/cli.ts) as a child
// process with HOME in a temp folder; Target files are written into targets/ and removed after each test. The Target's
// `path` does not exist, so nothing can start real work even if the check is missing.
// NOT covered: the exact wording of the message beyond naming `gate`; `report`, `schedule`, `status`, `follow`;
// the Target schema and loadTarget (which must keep accepting a missing gate); a passing `run`/`watch` with a valid gate.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { afterEach, expect, test } from "vitest";
import { git } from "./git.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const created: string[] = [];
afterEach(() => {
  for (const f of created.splice(0)) rmSync(f, { force: true });
});

function cli(args: string[]) {
  const home = mkdtempSync(join(tmpdir(), "lightsout-home-"));
  const r = spawnSync(process.execPath, ["src/cli.ts", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  return { status: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
}

function target(config: Record<string, unknown>): string {
  const name = `tgt-req-${randomUUID().slice(0, 8)}`;
  const file = join(root, "targets", `${name}.json`);
  created.push(file);
  const missing = join(tmpdir(), `no-such-repo-${randomUUID()}`);
  writeFileSync(file, JSON.stringify({ path: missing, base: "main", instructions: "x", ...config }));
  return name;
}

const commands = (name: string): Record<string, string[]> => ({
  run: ["run", name, "fix the typo in the readme"],
  resume: ["resume", name, "20261230-000000-abc"],
  retry: ["retry", name, "20261230-000000-abc"],
  watch: ["watch", name, "--once"],
  bench: ["bench", name],
});

const badGates: [string, Record<string, unknown>][] = [
  ["a missing gate", {}],
  ["an empty gate", { gate: [] }],
  ["a gate of blank strings", { gate: ["", "   "] }],
];

for (const [label, cfg] of badGates) {
  for (const cmd of ["run", "resume", "retry", "watch", "bench"]) {
    test(`${cmd} refuses a Target with ${label} and names gate`, () => {
      const name = target(cfg);
      const r = cli(commands(name)[cmd]);
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/\bgate\b/);
    });
  }
}

test("a Target with one blank and one real Gate command is not refused for its gate (control)", () => {
  const name = target({ gate: ["", "npm test"] });
  for (const cmd of ["resume", "retry", "bench"]) {
    const r = cli(commands(name)[cmd]);
    expect(r.status).not.toBe(0); // still fails, but for another reason: no such Task / no suite
    expect(r.err).not.toMatch(/\bgate\b/i);
  }
});

test("a Target with a normal gate list is not refused for its gate (control)", () => {
  const name = target({ gate: ["pnpm typecheck", "pnpm test"] });
  const r = cli(commands(name).resume);
  expect(r.err).not.toMatch(/\bgate\b/i);
});

function repo(files: Record<string, string>): string {
  const cwd = mkdtempSync(join(tmpdir(), "init-repo-"));
  git(cwd, ["init", "-q", "-b", "main"]);
  for (const [n, t] of Object.entries(files)) writeFileSync(join(cwd, n), t);
  return cwd;
}

test("init on a repo with no known scripts still writes a draft and says gate must be filled in", () => {
  const cwd = repo({ "package.json": JSON.stringify({ scripts: { build: "tsc" } }) });
  const name = `tgt-init-${randomUUID().slice(0, 8)}`;
  const file = join(root, "targets", `${name}.json`);
  created.push(file);
  const r = cli(["init", name, cwd]);
  expect(r.status).toBe(0);
  expect(existsSync(file)).toBe(true);
  expect(JSON.parse(readFileSync(file, "utf8")).gate).toEqual([]);
  // The echoed draft always contains "gate": []; the message must say more than that.
  const message = (r.out + r.err).replace(/"gate"\s*:\s*\[\s*\]/g, "");
  expect(message).toMatch(/\bgate\b/);
});

test("init on a repo with test and lint scripts writes them as the gate (control)", () => {
  const cwd = repo({ "package.json": JSON.stringify({ scripts: { lint: "x", test: "y" } }) });
  const name = `tgt-init-${randomUUID().slice(0, 8)}`;
  const file = join(root, "targets", `${name}.json`);
  created.push(file);
  const r = cli(["init", name, cwd]);
  expect(r.status).toBe(0);
  expect(JSON.parse(readFileSync(file, "utf8")).gate).toEqual(["npm run lint", "npm run test"]);
});
