// Docs accuracy: ADR 0008, GLOSSARY.md and README.md must match the code.
// Not covered: wording quality, whether the code should kill leftover processes
// (a separate issue), other ADRs/glossary terms, or README prose beyond commands.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const adr = read("docs/adr/0008-host-worktrees-no-docker.md");
const glossary = read("GLOSSARY.md").replace(/\r\n/g, "\n");
const readme = read("README.md");

// The definition paragraph of a glossary term (bold name to the next blank line).
function term(name: string): string {
  const m = glossary.match(new RegExp(`\\*\\*${name}\\*\\*:\\n([\\s\\S]*?)(\\n\\n|$)`));
  if (!m) throw new Error(`no glossary term ${name}`);
  return m[1];
}

test("ADR 0008 no longer claims the agent's processes are always killed before the Gate", () => {
  expect(adr).not.toMatch(/has exited and its processes are killed/);
  expect(adr).toMatch(/time ?out/i); // kill happens on a timeout only
});

test("ADR 0008 control: still lists sealed tests copied after exit and the PR being opened by lightsout", () => {
  expect(adr).toMatch(/sealed tests are copied into the worktree only after the agent exits/);
  expect(adr).toMatch(/lightsout, not the agent, pushes and opens the PR/);
});

test("Sealed tests are not described as written without seeing the code", () => {
  const t = term("Sealed tests");
  expect(t).not.toMatch(/without seeing the code/);
  expect(t).toMatch(/before the Task/i);
});

test("Sealed tests control: still locked before the build and part of the Gate", () => {
  const t = term("Sealed tests");
  expect(t).toMatch(/locked before the build/);
  expect(t).toMatch(/Part of the Gate/);
});

test("Intake marks Jira as planned, not built", () => {
  const t = term("Intake");
  expect(t).toMatch(/jira[^.]*\bplanned\b|\bplanned\b[^.]*jira/i);
  expect(t).toMatch(/GitHub issue/);
  expect(t).toMatch(/Azure Boards/);
});

test.each(["Readiness check", "Intent check"])("%s is marked as planned", (name) => {
  expect(term(name)).toMatch(/\bplanned\b|not built|not yet built/i);
});

test("a built term (Gate) is not marked planned", () => {
  expect(term("Gate")).not.toMatch(/\bplanned\b|not built/i);
});

test("README documents every command the CLI usage lists", () => {
  for (const cmd of ["init", "report", "bench"]) {
    expect(readme, cmd).toMatch(new RegExp(`pnpm lightsout ${cmd}\\b`));
  }
  expect(readme).toMatch(/bench --init/);
});

test("README no longer tells people only to copy targets/example.json", () => {
  const setup = readme.split("## Set up a Target")[1].split("\n## ")[0];
  expect(setup).toMatch(/pnpm lightsout init/);
});

test("README control: still documents run, watch, status and follow", () => {
  for (const cmd of ["run", "watch", "status", "follow", "schedule"]) {
    expect(readme, cmd).toMatch(new RegExp(`pnpm lightsout ${cmd}\\b`));
  }
});
