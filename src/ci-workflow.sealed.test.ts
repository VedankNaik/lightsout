// Sealed tests for the CI workflow: .github/workflows/*.yml runs typecheck and test on PRs and main, on Windows and Linux,
// with read-only permissions and pinned actions.
// Not covered: that GitHub accepts the YAML or actually runs it, that the check is required on `main` (the owner sets that
// by hand), the exact job/step names, Node/pnpm version choices, and caching. The YAML is checked as text (no parser is installed).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const repo = join(import.meta.dirname, "..");
const dir = join(repo, ".github", "workflows");

function workflows(): { name: string; text: string }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .map((f) => ({
      name: f,
      // drop comment lines so a "# pull_request_target" remark can't count either way
      text: readFileSync(join(dir, f), "utf8")
        .split(/\r?\n/)
        .filter((l) => !/^\s*#/.test(l))
        .join("\n"),
    }));
}
function ci(): string {
  const all = workflows();
  expect(all.length, "a workflow file exists in .github/workflows").toBeGreaterThan(0);
  const hit = all.find((w) => /pnpm\s+(run\s+)?test\b/.test(w.text) && /pnpm\s+(run\s+)?typecheck\b/.test(w.text));
  expect(hit, "one workflow runs both pnpm typecheck and pnpm test").toBeDefined();
  return hit!.text;
}

describe("workflow", () => {
  test("runs on pull requests and on pushes to main", () => {
    const t = ci();
    expect(t).toMatch(/^\s*pull_request\s*:/m);
    expect(t).toMatch(/^\s*push\s*:/m);
    expect(t).toMatch(/branches\s*:\s*(\[[^\]]*\bmain\b[^\]]*\]|\n(\s*-\s*\S+\n)*?\s*-\s*["']?main["']?\s*$)/m);
  });

  test("runs on Windows and Linux", () => {
    const t = ci();
    expect(t).toMatch(/windows-(latest|20\d\d)/);
    expect(t).toMatch(/ubuntu-(latest|2\d\.\d\d)/);
  });

  test("runs pnpm typecheck and pnpm test", () => {
    const t = ci();
    expect(t).toMatch(/run\s*:\s*pnpm\s+(run\s+)?typecheck\b/);
    expect(t).toMatch(/run\s*:\s*pnpm\s+(run\s+)?test\b/);
  });

  test("installs dependencies before running them, from the lockfile", () => {
    const t = ci();
    expect(t).toMatch(/pnpm\s+install\s+--frozen-lockfile|pnpm\s+i\s+--frozen-lockfile/);
    expect(t.search(/pnpm\s+install/)).toBeLessThan(t.search(/pnpm\s+(run\s+)?typecheck/));
  });
});

describe("safety", () => {
  test("permissions are declared at the top level and are read-only", () => {
    const t = ci();
    expect(t).toMatch(/^permissions\s*:\s*\n\s+contents\s*:\s*read\s*$/m);
    expect(t).not.toMatch(/:\s*write\b/);
    expect(t).not.toMatch(/write-all/);
  });

  test("every action is pinned to a full 40-hex commit SHA", () => {
    const t = ci();
    const uses = [...t.matchAll(/^\s*-?\s*uses\s*:\s*(\S+)/gm)].map((m) => m[1]!);
    expect(uses.length, "the workflow uses at least checkout").toBeGreaterThan(0);
    for (const u of uses) expect(u, u).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
  });

  test("does not use pull_request_target, which would run PR code with write access", () => {
    expect(ci()).not.toMatch(/pull_request_target/);
  });

  test("a failing step cannot be swallowed into a green check", () => {
    const t = ci();
    expect(t).not.toMatch(/continue-on-error\s*:\s*true/);
    expect(t).not.toMatch(/\|\|\s*(true|exit\s+0|:)/);
  });
});

describe("control", () => {
  test("package.json still defines the typecheck and test scripts the workflow calls", () => {
    const pkg = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
    expect(pkg.scripts.typecheck).toBe("tsc");
    expect(pkg.scripts.test).toBe("vitest run");
  });
});
