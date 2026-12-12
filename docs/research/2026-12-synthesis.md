# Synthesis: who fills which gap (2026-12-05)

This page sums up every note in `docs/research/` and the [survey](2026-12-factory-tools-survey.md). Each claim is cited in the note it comes from. Vocabulary follows the [glossary](../../GLOSSARY.md).

## The short version

- **The coding agent is a commodity.** Every source agrees, vendors included: factories differ in the orchestration around the agent (Mastra, Osmani, ADR 0001).
- **What fails is the return path to a person.** That covers questions without context, unclear status, waiting on reversible decisions, and work nobody has seen run (Kumar, Horthy, Osmani).
- **Every piece of a good factory exists somewhere, but no tool has them all.** The best parts come from different tools, listed below.

## Best in class, per gap

| Gap | Best source | How it works | Its own weakness |
|---|---|---|---|
| **`ticket` Ask channel** (question on the ticket, answer by comment, resume) | **eve** (Vercel, Apache-2.0); Foreman uses it | The question posts as an issue comment, and "the person's reply comment answers the pending request". The turn parks durably, survives restarts and holds no compute. Only trusted accounts' replies count | Foreman won't park *unattended* runs ("would park forever"); there's no timeout |
| **Durable pause driven by labels** | **Sortie** | The agent writes `blocked`, the issue gets a `needs-human` label and is parked, a person removes the label, and the next Run gets the park context | No park timeout; questions asked mid-run don't park |
| **Timeout policy** | **zeroshot**, **fabro** | zeroshot gives every question a deadline (7 days default, 30 max), and the workflow decides what a timeout does. fabro uses a per-question `default`, or else retries. Both fail closed | zeroshot locally fires the timeout only on a late answer; fabro waits forever if no timeout is set |
| **Caps that don't burn while waiting** | **fabro**, **Neon**, **loki-mode**, **Foreman**, **Fusion** | Step timeouts and stall watchdogs leave out human waits; attempts aren't used up while parked | — (now the common practice) |
| **Gate the agent can't touch** | **loki-mode** and **zeroshot** | loki-mode: a separate session writes acceptance tests blind, the harness seals them by sha256, holds some back, restores any the agent edits, and requires fail-before and pass-after. zeroshot: a private delivery-check program outside the checkout, with no credentials, whose verdict (`accepted`, `pending`, `repair`, `refused`) blocks push and merge | loki-mode has no sandbox (same-user host); zeroshot's local runs have no sandbox either |
| **Measuring how strong the Gate's tests are** | **100x-engineer-skill** | `verify mutate` plants single-edit defects in temp copies of the tracked files and counts how many a check catches. A low score means weak tests even when they failed before and pass after | Only a reader can tell a missed defect from an edit that changes nothing, so the score stays advisory. Its other `finish` checks test evidence by shape, which an agent on the same machine can fake |
| **Merge only the exact commit that passed** | **OpenHands watchdog** | A plain script; missing evidence blocks the merge, and a branch that has moved needs fresh review | It auto-merges (the dark end) |
| **Credentials out of the agent's reach** | **eve**; **loki-mode** ("Rule of Two") | eve: "The installation token never enters the sandbox; GitHub auth is added at the network firewall." loki-mode: the agent's worker never gets a GitHub token; only a supervisor or separate CI job publishes | eve needs a firewall-capable sandbox |
| *Counter-example* | **Fusion** | An agent read the daemon token as the same OS user and **approved its own approval request**. The fix is a string filter that, by Fusion's own account, "cannot be sound" | — the lesson: isolate at the OS level, not with prompts or filters |
| **Harness-opened draft PR** | **Pogon**, **fabro**, **Foreman** (policy ceiling), **loki-mode** | The harness pushes and opens the PR; the agent can't. Factory's own docs advise this too | zeroshot and Fusion open PRs as *ready*, by design |
| **Assumption log** | **loki-mode** (closest) | Intake writes assumptions to a receipt, and a choice the run made itself caps the verdict below VERIFIED | Assumptions made during implementation are only prompted, not enforced. Foreman's analyst lists `assumptions` but the PR doesn't require them. zeroshot marks them at planning only |
| **Plan gate before build** | **Neon**, **Mastra**, **Factory Missions** (and Osmani's "lit factory") | A person approves the plan; any other reply goes back as new instructions | loki-mode's plan gate auto-continues after 60 s at a terminal |
| **Task states** | **Neon** | intake → plan → build → verify → ship → measure, then done or stopped, in a table with an append-only event log | loki-mode has two overlapping vocabularies ("two vocabularies, not one", in its own words) |
| **Asking well** | **Kumar**, **12-factor-agents** | A question that stands on its own: context, options, recommendation, and what it blocks (Kumar). Shape: `question`, `context`, `urgency`, `format`, `choices` (12FA) | — |
| **Data isolation** | **Neon** | A copy-on-write production branch per request, checkpoints before migrations, and a schema diff in the PR | Neon-specific |
| **Sandbox** | **Sandcastle** (Docker, bwrap and more), **eve** (firewall sandbox) | Container or VM boundary | Many factories have none locally (Pogon, Fusion, loki-mode, zeroshot) |

## Findings that changed or confirmed our decisions

- **ADR 0001** (Sandcastle covers most of it; build only the gaps): confirmed. But the gaps are now *solved somewhere*, so a future design is mostly composition.
- **ADR 0002** (ticket-sized Tasks): confirmed by Horthy's "3–10 steps" via Osmani, and Kumar's WIP cap of 3.
- **ADR 0003** (`notify` timeout by risk): fabro's per-question default and zeroshot's per-question deadline are the first outside precedents. Both fail closed unless a default is set.
- **Exit and park, not hold open:** confirmed. fabro and early HumanLayer kept the worker alive while waiting; eve, Sortie, zeroshot and Fusion end the session and resume later.
- **Resume a fresh Run with a handoff note:** supported by Anthropic's docs, HumanLayer's `/iterate`, and Sortie putting park context in the prompt.

## Gaps nobody fills

1. **Unattended pause on the ticket, with a timeout.** eve has the comment mechanism but refuses to park unattended runs for lack of a timeout. zeroshot and fabro have timeouts but take answers through their own inboxes, not ticket comments.
2. **An enforced Assumption log during the build.** Every tool either only prompts for one or logs at planning only.
3. **A Gate that is both sealed and sandboxed.** loki-mode and zeroshot have the strongest Gates but no local sandbox. Sandcastle and eve have sandboxes but no Gate.

## Open design questions for lightsout

- Should a **plan gate** become part of the design? It's now recommended by four sources. Our design has a Readiness check but no plan approval.
- Should **Task states** follow Neon's set, kept on the ticket where a person can see them?
- Should the Gate follow **loki-mode's blind sealed tests**, **zeroshot's private verdict program**, or both?
- Should **data isolation** be in scope, or limited to Targets without databases?
