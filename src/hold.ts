export type ChangedFile = { status: string; path: string; /** Old path of a rename or copy. */ from?: string };

const DEPENDENCY_FILES = new Set(["package.json", "pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lockb"]);
const CONFIG_FILES = new Set(["pytest.ini", "conftest.py", "setup.cfg", "tox.ini", "pyproject.toml"]);
const CONFIG_PATTERNS = [/^(vitest|jest|playwright)\.config\./, /^vitest\.workspace\./, /^tsconfig.*\.json$/, /^\.mocharc/, /^\.eslintrc/, /^eslint\.config\./];
const AGENT_FILES = new Set(["CLAUDE.md", "AGENTS.md"]);

/** Parse `git diff --name-status -z ` output (rename detection on). */
export function parseNameStatus(out: string): ChangedFile[] {
  const parts = out.split("\0").filter(Boolean);
  const files: ChangedFile[] = [];
  for (let i = 0; i < parts.length;) {
    const status = parts[i++]!;
    if (/^[RC]/.test(status)) {
      if (i + 1 >= parts.length) break;
      files.push({ status, from: parts[i]!, path: parts[i + 1]! });
      i += 2;
    } else {
      if (i >= parts.length) break;
      files.push({ status, path: parts[i++]! });
    }
  }
  return files;
}

/** ADR 0016: a change to CI or agent instructions is never reviewed by an agent; it stays held for a person. Looks at every changed file, not only the first reason. */
export function humanOnlyFiles(files: ChangedFile[]): string[] {
  return files.filter((f) => [f.path, f.from].some((p) => p !== undefined && isHumanOnly(p.replaceAll("\\", "/")))).map((f) => f.path.replaceAll("\\", "/"));
}

function isHumanOnly(path: string): boolean {
  {
    const segments = path.split("/");
    const name = segments.at(-1)!;
    return segments[0] === ".github" || segments[0] === ".azure-pipelines" || name === "azure-pipelines.yml" || AGENT_FILES.has(name) || segments[0] === ".claude";
  }
}

/** Why a change needs a person's look before auto-merge (ADR 0012), or undefined when it can merge. */
export function mergeHoldReason(files: ChangedFile[], hold: string[] = []): string | undefined {
  const reasons: [string, string[]][] = [
    ["dependencies", []],
    ["CI", []],
    ["agent instructions", []],
    ["removed tests", []],
    ["safety-critical files", []],
    ["test or build config", []],
  ];
  const critical = hold.map((h) => h.replaceAll("\\", "/").replace(/^\.\//, ""));
  for (const { status, path: raw, from } of files) {
    const path = raw.replaceAll("\\", "/");
    for (const p of from === undefined ? [path] : [path, from.replaceAll("\\", "/")]) {
      const segments = p.split("/");
      const name = segments.at(-1)!;
      const add = (i: number) => { if (!reasons[i]![1].includes(path)) reasons[i]![1].push(path); };
      if (DEPENDENCY_FILES.has(name)) add(0);
      if (segments[0] === ".github" || segments[0] === ".azure-pipelines" || name === "azure-pipelines.yml") add(1);
      if (AGENT_FILES.has(name) || segments[0] === ".claude") add(2);
      if (status.startsWith("D") && (name.includes(".test.") || name.includes(".spec.") || segments.slice(0, -1).some((s) => s === "test" || s === "tests"))) add(3);
      if (CONFIG_FILES.has(name) || CONFIG_PATTERNS.some((r) => r.test(name))) add(5);
      if (critical.some((h) => (h.endsWith("/") ? p.startsWith(h) : p === h))) add(4);
    }
  }
  const hit = reasons.find(([, paths]) => paths.length);
  return hit ? `touches ${hit[0]}: ${hit[1].join(", ")}` : undefined;
}
