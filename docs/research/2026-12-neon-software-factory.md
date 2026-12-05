# "Building a software factory on Neon" (Russ Dias, Neon)

Source: <https://neon.com/blog/building-a-software-factory-on-neon>, dated 2026-12-02, read 2026-12-05. It's a product post from Neon, a Postgres company. It describes a reference design, not one they report running: there are no throughput, cost or success figures. The engineering detail (schema, SQL, CLI) is real, and the Neon features run throughout it.

## Summary

- **Shape:** requests (Slack threads, GitHub issues, alerts) become rows in a Postgres `work_items` table. A plain-code orchestrator, a scheduled `tick()`, moves each one through fixed stages: **intake → plan → build → verify → ship → measure**, ending in **done** or **stopped**. Every decision is an append-only row in `events`.
- **Rule one:** "Code decides the next step, not a model." Agents work inside a stage; the orchestrator owns the process.
- **What's new:** the **database is part of the sandbox**. Each request gets its own copy-on-write branch of production data, plus checkpoints, a schema diff and cleanup. "Agents never write to production."

## Design points, mapped to ours

| Neon design | lightsout concept | Fit |
|---|---|---|
| Stages intake → plan → build → verify → ship → measure, plus done or stopped | **Task states** (an open gap from the [Kumar note](2026-12-kumar-factories-were-a-mistake.md)) | **Fills it.** A concrete, small state set, each state with one meaning, kept outside the agent |
| Orchestrator `tick()`: advisory lock, claim one item with `for update skip locked` and a 30-minute lease, log the decision, start an agent | The sweep in the research's process model | Same "dumb loop, smart state" shape as Sortie and Symphony, in about one SQL query. A lease frees a dead worker's claim |
| Two human gates, both in the originating Slack or GitHub thread: **plan approval** and **PR review** | Readiness check; Delivery review | Matches Osmani's "lit factory": judgment goes upstream to the plan. A plan gate is something our design lacks |
| "Approving moves the request on. Any other reply sends it back to build with the new instructions" | `ticket` Ask channel resume | A simple, explicit reply rule. Any non-approval is new instructions, so no parsing is needed |
| "A request waiting on a person isn't claimed again, so it doesn't use up its attempts" | Caps while paused | **New point.** Waiting must not burn the retry budget. The survey's designs don't say this |
| Caps on concurrency, retries per stage (attempts < 3, reset on success) and spend per request, enforced in code: "A prompt that says 'don't spend too much' isn't a limit" | Caps | Confirms ours. Per-stage retries are finer-grained than our per-Run caps |
| A kill switch checked before every PR comment, deploy or message | `agent-stop` kill switch (baseline report) | Same idea, placed precisely: check it before each outward action, not only at start |
| A branch of production per request (`work/<id>`), with its own password; the agent sees only that connection string; expires after 7 days | Sandbox | **New dimension.** Our Sandbox covers code and processes, not data. A Task touching a schema needs its own data copy too |
| Checkpoint before each migration, backfill or retry; restore on failure, keeping the failed state on a side branch; snapshot production before a real migration (14-day expiry) | Gate, undo | Undo for data, which git gives code for free. The failed state stays inspectable |
| Preview deployment pointed at the request's branch; schema diff posted next to the code diff | Delivery | Gives the reviewer evidence beyond the diff. Compare Pogon's "Proof" section |
| Planning agents use the database read-only, with a limited role | Least privilege | Same as our scoped GitHub token, applied to data |
| Cleanup on close: delete the branches, revoke the request's AI-gateway credential | — | Per-Task credentials, revoked at the end. Our design had one shared token |

## Gaps in it

- **The agent opens the PR.** There's no harness-opened Delivery. Pogon and agent-pipeline do better.
- **Verification is CI, a critic agent and an engineer.** It doesn't say whether checks are out of the agent's reach. There's no Gate in our sense and no Assumption log.
- **Human waits have no timeout.** A request waits forever; it just doesn't burn attempts. Compare ADR 0003 and the survey's park-timeout section.
- **No results.** It reports no merge rate, cost or cycle time. A SQL query for median time to first PR is offered, with no output.

## What it adds to our research

1. **A ready-made state model** for the Task-states gap: a handful of stages plus two terminal states, held in a table with an append-only event log. That makes status visible and auditable, which answers Kumar's "what is done?".
2. **Data isolation as part of the Sandbox.** A factory working on apps with databases needs a per-Task data copy, an undo and a schema diff in the Delivery. Without that, migrations are the riskiest unguarded step.
3. **Waiting doesn't cost attempts.** Caps should count work, not time spent waiting on a person.
4. **Per-Task credentials, revoked on close,** are a cleaner trust boundary than one long-lived token.
5. **A plan gate before build** (approve, or reply with changes) is a cheap human checkpoint. Two independent sources now recommend it (Osmani, Neon).

## Leads to follow

- Mastra workflows' suspend and resume: <https://mastra.ai/docs/workflows/suspend-and-resume>. Another durable-pause pattern for the park-timeout comparison.
- Neon's durable workflow guide (Inngest on Neon Functions): <https://neon.com/guides/durable-workflow-on-neon-functions>.
