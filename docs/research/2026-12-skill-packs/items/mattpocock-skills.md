# Matt Pocock skills (mattpocock/skills)

**Verdict:** already installed (1.3.1) and the best fit of all the packs for daily TypeScript work. Update to 1.3.2. Its spine runs `grilling` → `to-spec` → `to-tickets` → `implement`/`tdd` → `code-review` → `pr` → `retro`. It is weak only where the author says so: no QA, deploy or monitoring skills.

## Brief

- **Link, author, licence:** <https://github.com/mattpocock/skills>, Matt Pocock (aihero.dev), MIT. *Observed* ([plugin.json][pj], accessed 2026-12-21).
- **Version:** installed 1.3.1; `main` is at 1.3.2 (last commit `6634aff`, 2026-12-19). *Observed* ([package.json on main][pkg], [changelog][cl], accessed 2026-12-21).
- **Stars:** 354k stars, 30k forks, 232 open issues (`gh api repos/mattpocock/skills`, 2026-12-21). *Observed.*
- **Install:** official Claude Code plugin from the `claude-plugins-official` marketplace (how it is installed here), or `npx skills add mattpocock/skills`. *Observed* (local cache path `~/.claude/plugins/cache/claude-plugins-official/mattpocock-skills/1.3.1`).

## 1. What it does

The plugin ships 27 skills ([plugin.json][pj]). Grouped by job:

| Job | Skills |
|---|---|
| Plan | `grill-with-docs`, `grilling`, `grill-me`, `to-spec`, `to-tickets`, `wayfinder` (map a large, unclear job), `research`, `to-questionnaire`, `triage` |
| Design | `codebase-design` (deep modules), `domain-modeling` (GLOSSARY.md, ADRs), `prototype`, `improve-codebase-architecture` |
| Build | `implement` (one ticket), `implement-spec` (a whole spec through parallel worktree subagents), `tdd`, `diagnosing-bugs` |
| Check and ship | `code-review` (Standards and Spec sub-agents), `pr` (PR body with a merge-danger call), `wizard` (bash script for human-only steps) |
| Look back | `retro` (turn session lessons into checks and steering files) |
| Anytime | `ask-matt` (router), `setup-matt-pocock-skills`, `handoff`, `teach`, `wait-what`, `writing-for-agents` |

Also in the repo but not in the plugin: `in-progress/` (`chief-of-staff`, `loop-me`, `setup-ts-deep-modules`, writing skills) and `misc/` (`git-guardrails-claude-code`, `setup-pre-commit`, `migrate-to-shoehorn`). *Observed* (local skill folders).

1.3.0 removed `resolving-merge-conflicts`: "the agent works through an in-progress merge or rebase conflict without a dedicated skill" ([changelog 1.3.0][cl]). super-board's skill registry still lists it as a conditional build skill, so super-board lags this pack. *Observed*.

## 2. Interactive or unattended

- **Wait for a person:** `grilling`, `grill-me`, `grill-with-docs`, `wayfinder`, `to-questionnaire`, `teach`, `triage`. `implement` asks when a ticket reference is ambiguous (1.3.2). *Observed* (skill descriptions; [changelog 1.3.2][cl]).
- **Safe unattended:** `tdd`, `diagnosing-bugs`, `codebase-design`, `domain-modeling`, `code-review` (when a fixed point is given), `pr`. *Inferred, high*: these are the ones super-board allows in its lanes ([super-board note](../../2026-12-super-board.md)), and their descriptions contain no ask step.
- **Implication:** in lightsout `instructions`, name only the safe ones (keepr and vismaya already name `tdd` and `diagnosing-bugs`).

## 3. Fit for daily TS/Node work

Strong. It is language-agnostic but written by a TypeScript educator. `tdd` and `diagnosing-bugs` suit vitest work, and the planning skills suit a ticket-driven workflow like lightsout's. Not for: UI design polish (no design skills), security auditing, deployment. *Inferred, high.*

## 4. Overlap

| This pack | Overlaps with | Note |
|---|---|---|
| `code-review` (Standards + Spec vs the issue) | built-in `/code-review` (correctness bugs at an effort level) | Different questions: "does it follow our rules and the ticket?" vs "is it buggy?". Use both. |
| `research` | the user's own `deep-dive` skill | Same job; `deep-dive` is richer (modes, wiki and ticket export). Keep one. |
| `retro` | pstack `reflect`/`correct` (see pstack item) | Same idea: turn lessons into checks. |
| `tdd` | pstack `tdd` | Same name and job. |
| `pr` | super-board's writing standard (PR shape) | Both define a PR body; `pr` adds a merge-danger call. |
| nothing | ponytail | ponytail is about how little to write; this pack has no minimal-change skill. They complement each other. |

## 5. Requirements

None beyond Claude Code. Tracker-aware skills (`triage`, `to-tickets`, `implement`) need `/setup-matt-pocock-skills` to record the issue tracker; this repo's CLAUDE.md already does. Subagent-dispatching skills: `implement-spec`, `code-review`, `codebase-design`, `improve-codebase-architecture`, `wayfinder`, `research`, `grilling`. *Observed* ([changelog 1.3.2][cl]).

## 6. Context cost

27 skill descriptions load into every session where the plugin is on. *Observed* ([plugin.json][pj]).

## 7. Evidence from users

232 open issues. Recent fixes are mostly wording and template bugs reported by users: invalid YAML front matter made six skills invisible to `npx skills` (fixed in 1.3.0), and wizard `.env` quoting (1.3.2). *Observed* ([changelog][cl]).

## Ideas for lightsout

- `diagnosing-bugs` 1.3.2: `diff` a forced mutation against a clean copy before trusting a red test, so an edit that changed nothing can't count as a failing test. This is the same check lightsout's mutation score needs ([changelog 1.3.2][cl]).
- `retro`: send mechanical findings to a deterministic check (lint rule, hook, CI job), and keep `CODING_STANDARDS.md` for judgement calls.

## Sources

- [pj]: local `~/.claude/plugins/cache/claude-plugins-official/mattpocock-skills/1.3.1/.claude-plugin/plugin.json`, read 2026-12-21. Upstream: <https://github.com/mattpocock/skills/blob/6634aff3416b/.claude-plugin/plugin.json>
- [pkg]: <https://github.com/mattpocock/skills/blob/6634aff3416b/package.json>: version 1.3.2, accessed 2026-12-21
- [cl]: <https://github.com/mattpocock/skills/blob/6634aff3416b/CHANGELOG.md>: 1.3.0–1.3.2 entries, accessed 2026-12-21
- `gh api repos/mattpocock/skills`: stars, forks, issues, licence, accessed 2026-12-21

[pj]: https://github.com/mattpocock/skills/blob/6634aff3416b/.claude-plugin/plugin.json
[pkg]: https://github.com/mattpocock/skills/blob/6634aff3416b/package.json
[cl]: https://github.com/mattpocock/skills/blob/6634aff3416b/CHANGELOG.md
