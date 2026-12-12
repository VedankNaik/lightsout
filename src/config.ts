import { existsSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { Channel } from "./notify.ts";

export const Target = z.object({
  path: z.string(),
  base: z.string().default("main"),
  intake: z.enum(["text", "file", "github", "azure-boards"]).default("text"),
  // A GitHub issue search such as "label:ready-for-agent"; `watch` starts the open issues it finds. Absent: no pickup.
  pickup: z.string().optional(),
  delivery: z.enum(["commit", "branch", "pr"]).default("commit"),
  instructions: z.string().default(""),
  // Off by default: a Task waits only for a question (ADR 0011).
  planGate: z.boolean().default(false),
  // Sealed acceptance tests, written before the build by a separate agent; `run` has a {files} placeholder.
  sealed: z.object({ run: z.string(), instructions: z.string().optional() }).optional(),
  // Merge the PR itself when sealed tests passed (ADR 0012). GitHub only; Azure PRs stay drafts.
  merge: z.boolean().default(false),
  // Repo-relative paths whose change holds the merge (ADR 0012); a trailing "/" means everything under that folder. Read from this Target file, never from the worktree.
  hold: z.array(z.string()).default([]),
  setup: z.array(z.string()).default([]),
  gate: z.array(z.string()).default([]),
  model: z.string().default("claude-sonnet-5-5"),
  // Claude Code plugin folders for every agent call (ADR 0013). The Target opts in; lightsout assumes none.
  plugins: z.array(z.string().refine((p) => isAbsolute(p) && existsSync(p), { error: (i) => `plugin folder not found (absolute path needed): ${i.input}` })).default([]),
  notify: z.array(Channel).default(process.platform === "win32" ? [{ kind: "toast", on: ["waiting", "done", "stopped"] }] : []),
  ask: z.object({ timeoutHours: z.number().positive().default(8) }).prefault({}),
  // maxBudgetUsd covers the whole Task, all agent calls together; each call gets what is left.
  caps: z
    .object({
      maxTurns: z.number().int().positive().default(150),
      maxBudgetUsd: z.number().positive().default(15),
      wallMinutes: z.number().positive().default(120),
      repairRounds: z.number().int().nonnegative().default(2),
    })
    .prefault({}),
});
export type Target = z.infer<typeof Target>;

export function loadTarget(file: string): Target {
  const parsed = Target.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) throw new Error(`${file}:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
