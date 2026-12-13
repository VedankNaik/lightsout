# Held PRs get an agent review, except CI and agent instructions

Amends [ADR 0012](0012-auto-merge-after-sealed-tests.md). A held PR waited for a person, and in practice the person read a review and said yes (PRs #88 and #89, 2026-12-12). The hold buys a second look, not a human decision, and it stalled the factory when nobody was around.

- **When**: in the ship state, after delivery, when `mergeHoldReason` held a PR that `canMerge`. Holds from the base sync (`syncError`, "base kept moving during verify") and "could not list the changed files" are not reviewed.
- **Human-only**: if any changed file is CI (`.github/`, `.azure-pipelines/`, `azure-pipelines.yml`) or agent instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/`), there is no review and the PR stays held. Decided from the full file list, not from the one reason `mergeHoldReason` returns.
- **Clean context**: a fresh agent call (no `resume`) with the Target's `model` and plugins, in a scratch detached checkout of the PR head. The prompt has the Task text, the hold reason, `git diff <base>..<head>` and the tail of the Gate, sealed and private-check output. Never the builder's summary, assumptions or session. Its cost counts against `maxBudgetUsd`.
- **Verdict**: JSON `{ "verdict": "approve" | "concerns", "notes": string }`, enforced by a JSON schema. `approve` merges as for an unheld PR; both verdicts are saved as `rec.heldReview`. `concerns`, invalid output or a failed call keep the PR held; with `concerns` the notes are posted as a PR comment and the ping says the Task is done but held.
- **Record**: on approve, the hold reason and notes are posted on the PR before the merge. If that comment cannot be posted, the PR stays held.
