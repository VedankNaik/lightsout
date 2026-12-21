# super-board and its writing standard (EricTechPro/super-board)

Full research: [../../2026-12-super-board.md](../../2026-12-super-board.md) (commit `d0b7d5a`, read 2026-12-21). This file fills only the fields of this comparison.

**Verdict:** don't install it for daily development. It's an autonomous board runner that overlaps with lightsout, and it installs into each project's `.claude/` and `AGENTS.md`. Borrow the writing standard's PR shape instead, if you want one.

## Brief

- **Link, author, licence:** <https://github.com/EricTechPro/super-board>, Eric Tech, MIT. 919 stars, 232 forks, 43 open issues. `VERSION` says 3.3.0; the newest release is v3.1.2 (2026-10-12); last push 2026-10-29. *Observed.*
- **Install:** `curl -fsSL https://raw.githubusercontent.com/EricTechPro/super-board/main/get.sh | bash` in the project folder, or `/plugin marketplace add EricTechPro/super-board` (the plugin ships skills only, and onboarding adds hooks and scripts). *Observed.*

## 1. What it does

9 skills: `/super-board` (runs the board), `/super-collect` (finds bugs in Sentry, PostHog, issues and PRs), `/ui-refine-loop` (UI polish loop using Impeccable), `/visual` (one HTML page: recap, plan, code map) and `/git-sync`, plus the lane skills `super-build`, `super-qa`, `super-review` and `pr-security-review`. Also 6 guard hooks and a merge gate script. *Observed.*

**Writing standard** (<https://erictechpro.github.io/super-board/writing-standard/>): fixed shapes for commits (`emoji [type] scope: subject` plus bullets), PR bodies (status line, Problem, Solution, acceptance-criteria checklist with a proof line each, lane timeline, before and after screenshots, Risk), tickets (Problem, Context, Fix, AC, Risk, Blocked by) and bot comments. It's a reference page plus `skills/super-board/references/writing-standard.md`, not a separate skill. *Observed.*

## 2. Interactive or unattended

The board lanes are unattended by design and forbid interactive skills. Onboarding (8 steps) and `lint` are interactive. *Observed.*

## 3. Fit for daily TS/Node work

Only if you want a GitHub-Project-driven autonomous loop, which is the job lightsout already does with stronger proof (sealed tests). `/visual` and `/git-sync` are usable on their own but come with the whole install. *Inferred, high.*

## 4. Overlap

- With lightsout: the whole loop (intake, build, review, merge gate).
- With mattpocock-skills: depends on it. It requires about 10 of its skills, and still lists `resolving-merge-conflicts`, which 1.3.0 removed.
- With ponytail: requires `ponytail:ponytail`, with a built-in fallback.
- With built-in `/security-review`: `pr-security-review` is a port of Anthropic's claude-code-security-review. It leaves the built-in alone.
- With the user's own skills: `/git-sync` overlaps with plain git use; `/visual` overlaps with the artifacts server.

## 5. Requirements

Claude Code with dynamic workflows on, `gh` with project scope, `jq`, bash 3.2+, Python 3.9+, and Node for the helper installs. It requires `verification-before-completion` and `testing-strategy`, which nothing installs. *Observed.*

## 6. Context cost

9 skills, plus Matt Pocock's 27 that it installs. *Observed.*

## 7. Evidence from users

43 open issues (not read). *Not checked in detail.*
