export type ChangedFile = { status: string; path: string; /** Old path of a rename or copy. */ from?: string };

const DEPENDENCY_FILES = new Set([
  "package.json", "pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lockb", "bun.lock", "npm-shrinkwrap.json",
  "requirements.txt", "Pipfile", "Pipfile.lock", "poetry.lock", "uv.lock", "pdm.lock",
  "go.mod", "go.sum", "Cargo.toml", "Cargo.lock", "pom.xml", "build.gradle", "build.gradle.kts", "gradle.lockfile",
  "Gemfile", "Gemfile.lock", "composer.json", "composer.lock", "packages.lock.json", "Directory.Packages.props",
  "mix.exs", "mix.lock", "Package.swift", "Package.resolved", "pubspec.yaml", "pubspec.lock",
]);
const DEPENDENCY_PATTERNS = [/^requirements.*\.txt$/, /\.(csproj|fsproj|vbproj)$/];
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
  return files.filter((f) => [f.path, f.from].some((p) => p !== undefined && (isCi(p) || isAgentFile(p)))).map((f) => f.path.replaceAll("\\", "/"));
}

const norm = (path: string) => path.replaceAll("\\", "/");

/** Whether `path` is under a hold entry: `\` is `/`, a leading `./` is dropped, a trailing `/` means the whole folder. */
export function isHeld(path: string, hold: string[]): boolean {
  const p = norm(path);
  return hold.map((h) => norm(h).replace(/^\.\//, "")).some((h) => (h.endsWith("/") ? p.startsWith(h) : p === h));
}

/** A CI file: `.github/`, `.azure-pipelines/` or `azure-pipelines.yml`. */
export function isCi(path: string): boolean {
  const segments = norm(path).split("/");
  return segments[0] === ".github" || segments[0] === ".azure-pipelines" || segments.at(-1) === "azure-pipelines.yml";
}

/** An agent instruction file: `CLAUDE.md`, `AGENTS.md` or `.claude/`. */
export function isAgentFile(path: string): boolean {
  const segments = norm(path).split("/");
  return AGENT_FILES.has(segments.at(-1)!) || segments[0] === ".claude";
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
  for (const { status, path: raw, from } of files) {
    const path = raw.replaceAll("\\", "/");
    for (const p of from === undefined ? [path] : [path, from.replaceAll("\\", "/")]) {
      const segments = p.split("/");
      const name = segments.at(-1)!;
      const add = (i: number) => { if (!reasons[i]![1].includes(path)) reasons[i]![1].push(path); };
      if (DEPENDENCY_FILES.has(name) || DEPENDENCY_PATTERNS.some((r) => r.test(name))) add(0);
      if (isCi(p)) add(1);
      if (isAgentFile(p)) add(2);
      if (status.startsWith("D") && (name.includes(".test.") || name.includes(".spec.") || segments.slice(0, -1).some((s) => s === "test" || s === "tests"))) add(3);
      if (CONFIG_FILES.has(name) || CONFIG_PATTERNS.some((r) => r.test(name))) add(5);
      if (isHeld(p, hold)) add(4);
    }
  }
  const hit = reasons.find(([, paths]) => paths.length);
  return hit ? `touches ${hit[0]}: ${hit[1].join(", ")}` : undefined;
}
