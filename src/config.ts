import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";
import { Channel } from "./notify.ts";
import { isHeld } from "./hold.ts";

// Words of a command line; a quoted word is taken whole.
function words(command: string): string[] {
  return [...command.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
}

const pluginFolders = z.array(z.string().refine((p) => isAbsolute(p) && existsSync(p), { error: (i) => `plugin folder not found (absolute path needed): ${i.input}` }));
const StageSettings = z.object({ model: z.string().optional(), plugins: pluginFolders.optional() });

export const Target = z.object({
  path: z.string(),
  base: z.string().default("main"),
  intake: z.enum(["text", "file", "github", "azure-boards"]).default("text"),
  // A GitHub issue search such as "label:ready-for-agent"; `watch` starts the open issues it finds. Absent: no pickup.
  pickup: z.string().optional(),
  /** Respect native GitHub dependencies, optionally limiting intake to selected issues. */
  github: z.object({ issues: z.array(z.number().int().positive()).optional() }).optional(),
  /** Independent review sessions. Optional evidence comes from the private check. */
  reviews: z.array(z.object({
    name: z.string().regex(/^[\w-]+$/),
    instructions: z.string().trim().min(1),
    evidence: z.object({
      context: z.string().regex(/^[\w-]+\.(json|txt|md)$/),
      images: z.array(z.string().regex(/^[\w-]+\.png$/)).min(1).max(12).optional(),
    }).optional(),
  })).nonempty().optional(),
  delivery: z.enum(["commit", "branch", "pr"]).default("commit"),
  instructions: z.string().default(""),
  // Off by default: a Task waits only for a question (ADR 0011).
  planGate: z.boolean().default(false),
  // Sealed acceptance tests, written before the build by a separate agent; `run` has a {files} placeholder.
  sealed: z.object({ run: z.string(), instructions: z.string().optional(), mutants: z.number().int().min(0).default(10) }).optional(),
  // Merge the PR itself when sealed tests passed (ADR 0012). GitHub only; Azure PRs stay drafts.
  merge: z.boolean().default(false),
  // Merge a PR that reports no checks at all (a repo without CI). Off by default: no checks may mean CI has not started.
  // Typed optional so hand-built Targets in tests still typecheck; parsing always yields a boolean.
  allowNoChecks: z.boolean().default(false) as unknown as z.ZodOptional<z.ZodBoolean>,
  // Repo-relative paths whose change holds the merge (ADR 0012); a trailing "/" means everything under that folder. Read from this Target file, never from the worktree.
  hold: z.array(z.string()).default([]),
  // ADR 0006: a shell command line for the private check, run in the fresh checkout after the Gate and sealed tests. Read from this Target file, never from the worktree.
  privateCheck: z.string().optional(),
  // ADR 0019: PNG names the private check writes to $LIGHTSOUT_EVIDENCE; a delivered PR shows them, stored on the `lightsout-evidence` branch. Off unless listed.
  screenshots: z.array(z.string().regex(/^[\w-]+\.png$/)).min(1).max(12).optional(),
  // A shell command run once in `path` after lightsout merges a PR, with LIGHTSOUT_MERGE_COMMIT and LIGHTSOUT_PR_URL set. A failure is recorded, pinged and pauses pickup until `resume-pickup`. Read from this Target file, never from the worktree.
  afterMerge: z.string().trim().min(1).optional(),
  setup: z.array(z.string()).default([]),
  gate: z.array(z.string()).default([]),
  model: z.string().default("claude-sonnet-5-5"),
  // Claude Code plugin folders for every agent call (ADR 0013). The Target opts in; lightsout assumes none.
  plugins: pluginFolders.default([]),
  // Names of environment variables to pass to the agent, setup and Gate commands on top of the short default list.
  passEnv: z.array(z.string().min(1)).default([]),
  // Optional per-stage model and plugins; each falls back to the Target's own. A stage `plugins` list replaces the Target's (an empty list means none).
  stages: z.object({ seal: StageSettings.optional(), build: StageSettings.optional(), review: StageSettings.optional() }).optional(),
  notify: z.array(Channel).default(process.platform === "win32" ? [{ kind: "toast", on: ["waiting", "done", "stopped"] }] : []),
  ask: z.object({ timeoutHours: z.number().positive().default(8) }).prefault({}),
  // maxBudgetUsd covers the whole Task, all agent calls together; each call gets what is left.
  caps: z
    .object({
      maxTurns: z.number().int().positive().default(150),
      maxBudgetUsd: z.number().positive().default(15),
      // Optional spending limit per local day for the Target: once reached, `watch` starts no new Task until the next day. Resumed and retried Tasks still run.
      maxDailyUsd: z.number().positive().optional(),
      wallMinutes: z.number().positive().default(120),
      // Ends an agent call that sends no event this long; the wait for a tool result does not count..
      stallMinutes: z.number().positive().default(15),
      repairRounds: z.number().int().nonnegative().default(2),
      // Time limit for each setup, Gate and sealed-test command (default 30 minutes, see commandLimitMs); a command that runs longer is killed with everything it started.
      commandMinutes: z.number().positive().default(30),
    })
    .prefault({}),
}).superRefine((t, ctx) => {
  if (t.github && t.intake !== "github") ctx.addIssue({ code: "custom", message: "github requires GitHub intake" });
  if (t.reviews?.some(r => r.evidence) && !t.privateCheck) ctx.addIssue({ code: "custom", message: "review evidence requires a privateCheck" });
  if (t.privateCheck === undefined) return;
  const all = words(t.privateCheck);
  if (!all.some((w) => w)) { ctx.addIssue({ code: "custom", path: ["privateCheck"], message: "privateCheck is empty" }); return; }
  const fail = (word: string, why: string) => ctx.addIssue({ code: "custom", path: ["privateCheck"], message: `privateCheck ${why}: ${word}` });
  all.forEach((word, i) => {
    if (word.startsWith("-") || word === "") return;
    // A bare first word is a program name.
    if (i === 0 && !/[\\/]/.test(word)) return;
    // Any other relative path resolves in the checkout, which is the Target's own code.
    if (!isAbsolute(word)) return fail(word, "may only use absolute paths (a relative path runs code from the checkout, which the agent controls)");
    const rel = relative(resolve(t.path), resolve(word));
    if (rel.startsWith("..") || isAbsolute(rel)) return;
    if (!isHeld(rel, t.hold)) fail(word, "must live outside the Target's path, which the agent controls, or under a hold entry");
  });
});
// passEnv, commandMinutes and stallMinutes are optional in the type so a Target built by hand need not list it; parsing always fills it.
type Parsed = z.infer<typeof Target>;
export type Target = Omit<Parsed, "caps" | "passEnv"> & { passEnv?: string[]; caps: Omit<Parsed["caps"], "commandMinutes" | "stallMinutes"> & { commandMinutes?: number; stallMinutes?: number } };

export function loadTarget(file: string): Target {
  const parsed = Target.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) throw new Error(`${file}:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** Loads a Target for a command that delivers work: its Gate must have at least one non-blank command, or nothing would be checked. */
export function loadRunnableTarget(file: string): Target {
  const target = loadTarget(file);
  if (!target.gate.some((c) => c.trim() !== "")) throw new Error(`${file}: "gate" needs at least one non-blank command; without one nothing is checked before delivery`);
  return target;
}

/** Time limit in ms for each setup, Gate and sealed-test command: caps.commandMinutes, 30 minutes when unset. */
export const commandLimitMs = (caps: { commandMinutes?: number }) => (caps.commandMinutes ?? 30) * 60_000;

/** The model and plugins for a stage: the stage's own setting, else the Target's. */
export function stageSettings(target: Pick<Target, "model" | "plugins" | "stages">, stage: "seal" | "build" | "review"): { model: string; plugins: string[] } {
  const s = target.stages?.[stage];
  return { model: s?.model ?? target.model, plugins: s?.plugins ?? target.plugins };
}
