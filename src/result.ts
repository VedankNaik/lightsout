import { z } from "zod";

export const Assumption = z.object({ point: z.string(), assumed: z.string(), why: z.string(), risk: z.enum(["low", "high"]) });

// A plain string is a high-risk question with no default; low risk without a default counts as high.
const Question = z
  .union([
    z.string().min(1).transform((text) => ({ text, risk: "high" as const, default: undefined as string | undefined })),
    z.object({ text: z.string().min(1), risk: z.enum(["low", "high"]), default: z.string().min(1).optional() }),
  ])
  .transform((q) => ({ ...q, risk: q.default ? q.risk : ("high" as const) }));

const Result = z.object({
  summary: z.string(),
  assumptions: z.array(Assumption),
  // Agents often send null for "no question".
  question: Question.nullish().transform((q) => q ?? undefined),
});
export type AgentResult = z.infer<typeof Result>;

export const SealFiles = z.object({ files: z.array(z.string().min(1)).min(1) });

/** The held-PR reviewer's verdict (ADR 0016). */
export const HeldReview = z.object({ verdict: z.enum(["approve", "concerns"]), notes: z.string() });
export type HeldReviewResult = z.infer<typeof HeldReview>;

/** JSON Schema for `claude --json-schema`, built from the zod schema so it can't drift from it. */
const jsonSchema = (s: z.ZodType) => z.toJSONSchema(s, { io: "input", target: "draft-7" }) as Record<string, unknown>;
export const resultJsonSchema = jsonSchema(Result);
export const sealFilesJsonSchema = jsonSchema(SealFiles);
export const heldReviewJsonSchema = jsonSchema(HeldReview);

/** Parse the agent's last message. `reason` is set when the Run must end `stopped`. */
export function parseResult(text: string | undefined): { result?: AgentResult; reason: string } {
  // Agents often wrap the JSON in a fence or prose, so take the outermost braces.
  const body = text?.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  if (!body) return { reason: "no result in the agent's last message" };
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { reason: "result is not valid JSON" };
  }
  const r = Result.safeParse(json);
  if (!r.success) return { reason: `invalid result: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}` };
  if (r.data.question) return { result: r.data, reason: `agent asked: ${r.data.question.text}` };
  return { result: r.data, reason: "" };
}
