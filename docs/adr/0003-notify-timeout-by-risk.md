# On a `notify` timeout, assume only low-risk answers

When the `notify` Ask channel times out, each question is handled by its risk. A low-risk question takes its recommended default, recorded as an Assumption. A high-risk question blocks the Task. High risk means a wrong answer would change user-visible behaviour, data or schema, security, or a public API. The durable-workflow tools surveyed (Temporal, Azure Durable Task, GitHub Environments) never assume on timeout. They escalate, reject or cancel, because an answer taken on timeout is an Assumption nobody chose (see `docs/research/2026-12-factory-tools-survey.md`, section 6). We keep that rule for high-risk questions. `notify`, though, is a short wait while the owner is likely nearby, and blocking on every trivial question would undo the point of running unattended.

Precedent: Fabro does the same, per question. A gate's `timeout_seconds` falls back to a configured `default` or `human.default_choice`. With no default, the gate retries, and an unanswered gate never counts as approval (`docs/public/human-tools/interviews.mdx` at `0f2e34c6`; see `docs/research/2026-12-fabro.md`). zeroshot gives every question a deadline and lets the workflow route the timeout (`docs/research/2026-12-zeroshot.md`). Neither assumes by default. Both make the default an explicit choice made per question, which is what our risk split does.

## Considered Options

- **Always assume on timeout** (the original plan): rejected, because it goes against every documented pattern for high-stakes questions.
- **Always block on timeout**: rejected, because it stalls a Task over questions whose default is almost certainly fine.
