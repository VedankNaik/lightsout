import { z } from "zod";

const Result = z.object({
  summary: z.string(),
  assumptions: z.array(z.object({ point: z.string(), assumed: z.string(), why: z.string(), risk: z.enum(["low", "high"]) })),
  question: z.string().min(1).optional(),
});
export type AgentResult = z.infer<typeof Result>;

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
  if (r.data.question) return { result: r.data, reason: `agent asked: ${r.data.question}` };
  return { result: r.data, reason: "" };
}
