export type ChangedFile = { status: string; path: string };

const DEPENDENCY_FILES = new Set(["package.json", "pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lockb"]);
const CONFIG_FILES = new Set(["pytest.ini", "conftest.py", "setup.cfg", "tox.ini", "pyproject.toml"]);
const CONFIG_PATTERNS = [/^(vitest|jest|playwright)\.config\./, /^vitest\.workspace\./, /^tsconfig.*\.json$/, /^\.mocharc/, /^\.eslintrc/, /^eslint\.config\./];
const AGENT_FILES = new Set(["CLAUDE.md", "AGENTS.md"]);

/** Parse `git diff --name-status -z --no-renames` output. */
export function parseNameStatus(out: string): ChangedFile[] {
  const parts = out.split("\0").filter(Boolean);
  const files: ChangedFile[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) files.push({ status: parts[i]!, path: parts[i + 1]! });
  return files;
}

/** ADR 0016: a change to CI or agent instructions is never reviewed by an agent; it stays held for a person. Looks at every changed file, not only the first reason. */
export function humanOnlyFiles(files: ChangedFile[]): string[] {
  return files.map((f) => f.path.replaceAll("\\", "/")).filter((path) => {
    const segments = path.split("/");
    const name = segments.at(-1)!;
    return segments[0] === ".github" || segments[0] === ".azure-pipelines" || name === "azure-pipelines.yml" || AGENT_FILES.has(name) || segments[0] === ".claude";
  });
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
  for (const { status, path: raw } of files) {
    const path = raw.replaceAll("\\", "/");
    const segments = path.split("/");
    const name = segments.at(-1)!;
    if (DEPENDENCY_FILES.has(name)) reasons[0]![1].push(path);
    if (segments[0] === ".github" || segments[0] === ".azure-pipelines" || name === "azure-pipelines.yml") reasons[1]![1].push(path);
    if (AGENT_FILES.has(name) || segments[0] === ".claude") reasons[2]![1].push(path);
    if (status.startsWith("D") && (name.includes(".test.") || name.includes(".spec.") || segments.slice(0, -1).some((s) => s === "test" || s === "tests"))) reasons[3]![1].push(path);
    if (CONFIG_FILES.has(name) || CONFIG_PATTERNS.some((r) => r.test(name))) reasons[5]![1].push(path);
    if (critical.some((h) => (h.endsWith("/") ? path.startsWith(h) : path === h))) reasons[4]![1].push(path);
  }
  const hit = reasons.find(([, paths]) => paths.length);
  return hit ? `touches ${hit[0]}: ${hit[1].join(", ")}` : undefined;
}
