# Skill packs on the super-board Explore page: which help daily development, and where they overlap

Date: 2026-12-21 · Mode: landscape · Depth: scan · Re-check by: 2027-03-21

## Answer / what changes because of this

- **Keep what you have.** The Matt Pocock skills (update 1.3.1 → 1.3.2) and ponytail cover most of daily TypeScript work between them, and they barely overlap: one decides *what* to build and how to test it, the other *how little* to write.
- **Add Cloudflare's security-audit, run by hand weekly or before a release.** It is the only pack that audits code already merged. Keep the built-in `/security-review` for each change. Run it in a container or VM: upstream asks for that, and an older version deleted a Windows user's `~/.claude` and `~/.ssh` (issue #128).
- **Impeccable only in the Studio (vismaya) repo**, installed per project. It's frontend design only, and at user level its hooks run in every repo.
- **pstack is optional.** If you try it, use the official plugin and a few commands you type yourself (`blast-radius`, `interrogate`, `how`, `why`). Most of the rest duplicates ponytail and Matt Pocock. Skip the third-party port and the `poteto-mode` router.
- **Don't install super-board.** It overlaps with lightsout. Borrow its PR writing shape if you want one.

## Comparison

| | Matt Pocock skills | ponytail | pstack | Impeccable | Cloudflare security-audit | super-board |
|---|---|---|---|---|---|---|
| Status | ✅ installed 1.3.2 (from the author's marketplace; Anthropic's pins 1.3.1) | ✅ installed 5.3.3 | not installed | not installed | not installed | not installed |
| Licence | MIT | not checked | MIT | Apache-2.0 | MIT | MIT |
| Latest | 1.3.2, 2026-12-19 | — | 0.15.51, 2026-12-04 | 4.13.16 stable, 2026-12-14 (4.13.20 beta 2026-12-21) | see item | 3.3.0 (release v3.1.2) |
| Install | `/plugin marketplace add mattpocock/skills` → `mattpocock-skills@mattpocock` | plugin | `/plugin marketplace add cursor/plugins` → `pstack@cursor-plugins` | `/plugin marketplace add pbakaus/impeccable` or `npx impeccable install` | copy `skills/security-audit` into `~/.claude/skills/` (no symlink) | `get.sh` into each project |
| Job | plan → spec → tickets → TDD → review → PR → retro | write the least code that works; review for bloat | deep code reading, adversarial review, verification skills, principles | UI design: critique, audit, polish | security audit of the whole repo, plus a diff gate | autonomous GitHub board loop |
| Fits daily TS/Node | ✅ all work | ✅ all work | ⚠ a few commands | ⚠ frontend only | ⚠ periodic, not daily | ❌ overlaps lightsout |
| Safe unattended (lightsout run) | ⚠ `tdd`, `diagnosing-bugs`, `codebase-design`, `code-review`, `pr` only | ✅ | ❌ router can't start from `claude -p` (cursor/plugins#1173) | ❌ interviews wait; `live` needs a person | ❌ full audit waits for approvals; ✅ diff-gate scripts are built for CI | n/a |
| Context cost | 27 descriptions every session | 6 skills | ~0 (59 of 60 only run when typed) | small (1 skill, 5 subagent descriptions); one `critique` ≈ 200k tokens | ~490 chars always; 40 KB when run | 9 skills + Matt Pocock's 27 |
| Run cost | normal | normal | normal | normal | $17–51 and 1–2.5 h per medium-repo audit | normal |
| Extra requirements | none | none | none for the core; multi-model panels fall back to Claude | Rust binary downloaded once; Chrome or Edge for `live` and `generate` | Node 18+, git, subagents; container or VM advised | `gh`, `jq`, bash, Python, dynamic workflows |

Each cell comes from the item files in [2026-12-skill-packs/items/](2026-12-skill-packs/items/).

## Where they overlap

| Job | Covered by | Keep |
|---|---|---|
| Write the least code | ponytail · pstack principles (`laziness-protocol`, `subtract-before-you-add`, `minimize-reader-load`) | ponytail |
| Find over-engineering in a diff | `ponytail-review` · built-in `/simplify` · pstack `deslop` (port only) | `ponytail-review` to judge, `/simplify` to apply fixes |
| Code review | Matt Pocock `code-review` (standards and the ticket's spec) · built-in `/code-review` (correctness bugs) · pstack `interrogate` / `blast-radius` (keep only findings a test proves) | the first two: they answer different questions. pstack's pair is an optional extra for risky changes |
| TDD | Matt Pocock `tdd` · pstack `tdd` | Matt Pocock |
| Bug hunting | Matt Pocock `diagnosing-bugs` · pstack bug-fix playbook | Matt Pocock |
| Module design | Matt Pocock `codebase-design` · pstack `architect` | Matt Pocock |
| PR body | Matt Pocock `pr` · pstack opening-a-PR playbook · super-board writing standard | Matt Pocock `pr` |
| Turn lessons into checks | Matt Pocock `retro` · pstack `reflect` / `correct` | `retro` |
| Watch a PR until merged | pstack `babysit` · built-in `/steward`, `/ship` | built-ins |
| Research | Matt Pocock `research` · your `deep-dive` skill | `deep-dive` (it has modes and exports) |
| Security on a change | built-in `/security-review` · super-board's `pr-security-review` · Cloudflare diff mode | `/security-review` |
| Security of the whole repo | Cloudflare full audit | Cloudflare (nothing else does this) |
| UI design | Impeccable only | Impeccable, in the Studio repo |

Two conflicts:

- **Impeccable vs ponytail.** Impeccable tells the agent "Finish the job. No hedging, no shortcuts"; ponytail tells it to make the smallest change. Only one should steer a UI session.
- **super-board vs Matt Pocock.** super-board still requires `resolving-merge-conflicts`, which Matt Pocock removed in 1.3.0.

## Findings by item

- **[Matt Pocock skills](2026-12-skill-packs/items/mattpocock-skills.md).** 27 skills, 354k stars, very active (releases go out weekly or faster). The best fit. Seven of its skills wait for a person (`grilling`, `grill-me`, `grill-with-docs`, `wayfinder`, `to-questionnaire`, `teach`, `triage`), so keep them out of lightsout `instructions`. Worth borrowing for lightsout: 1.3.2's `diagnosing-bugs` diffs a forced mutation against a clean copy before trusting a red test. *Observed.*
- **[pstack](2026-12-skill-packs/items/pstack.md).** By Lauren Tan (poteto). Cursor has shipped an official Claude Code install since 2026-10-16, so the port (michael-denyer/pstack-claude) is no longer needed. The port loads all 69 skills, plus a session-start hook that sends every multi-file task to `poteto-mode`. super-board's map is out of date: 7 of the skills it lists come from a different plugin (`cursor-team-kit`). There are open Claude Code bugs, including a worktree audit that can mark an in-use worktree safe to delete (#1580). *Observed.*
- **[Impeccable](2026-12-skill-packs/items/impeccable.md).** By Paul Bakaus, 129k stars, releases almost daily, so pin a version. One skill with 24 sub-commands, 5 subagents and 3 hooks. It had two Windows hook bugs, both fixed: exit 127 in 4.9.0 (#1462), and a 33–39 s turn-end hook (#1237). Its deterministic detector uses no LLM. A paid plan adds 20 rules `[uncertain: from a summary of the pricing page]`. *Observed* unless marked.
- **[Cloudflare security-audit](2026-12-skill-packs/items/cloudflare-security-audit.md).** One skill with five modes: guidance, threat model, diff review, full audit, six-phase audit. super-board's "6 phases" describes the optional, slower mode, not the default. A single run finds about half of what repeated runs find; Cloudflare advises two runs for high-stakes code. About half of medium and low findings are noise, by its own figure. Covers Node (`child_process`, Express, Vite, Workers, `pnpm-lock.yaml`). I found no Fastify, Hono or Next.js sections. **Review before sharing externally.** *Observed.*
- **[super-board](2026-12-skill-packs/items/super-board.md).** See the [full note](2026-12-super-board.md).

## What this means for lightsout Targets (ADR 0013)

- Already right: keepr and vismaya load the Matt Pocock pack and name `tdd` and `diagnosing-bugs`.
- Candidate to add to every Target: ponytail (all its skills run unattended). Measure with `lightsout bench` before keeping it.
- Don't add to Targets: pstack's router, Impeccable's interviews, the Cloudflare full audit. They wait for a person.
- Worth copying into lightsout's Gate later: the Cloudflare diff mode's fail-closed exit codes (2 = did not run, 4 = incomplete), its threat-model file read from the merge base so a PR can't switch off its own review, and its baseline of known findings.

## Open questions & uncertain

- Cloudflare's star count (89k for a repo about six months old) looked high; the item file marks it `[uncertain]`.
- I didn't test whether `npx skills ... -g --copy` makes a correct global copy of the Cloudflare skill.
- I didn't check what Impeccable's session-start hook adds to context.
- I didn't test whether `claude -p "/pstack:poteto-mode …"` gets around cursor/plugins#1173.
- I didn't look up ponytail's author and licence.

## Method & limits

Primary sources only: each pack's repo (README, SKILL.md files, changelogs, releases, issues) through `gh` and the web, plus the installed Matt Pocock plugin read from disk. Three research agents covered pstack, Impeccable and Cloudflare in parallel, each against the same frozen fields ([outline](2026-12-skill-packs/outline.md)). I covered the Matt Pocock pack and super-board. I re-checked three agent claims at the source: pstack's entry in `cursor/plugins` marketplace.json, Impeccable's latest release, and Cloudflare's README cost figures. All three held. Nothing was installed or run. The run ended when every field was filled or marked not found. Based on public sources only; no internal sources apply.

## Sources

Per-item citations, pinned to commits, are in each item file. Key ones:

- <https://github.com/mattpocock/skills/blob/6634aff3416b/CHANGELOG.md>: 1.3.0–1.3.2 changes, accessed 2026-12-21
- `cursor/plugins` `.claude-plugin/marketplace.json`: pstack entry with source `./harness/pstack/claude-code`, accessed 2026-12-21
- `gh api repos/pbakaus/impeccable/releases`: skill-v4.13.20 pre-release on 2026-12-21, accessed 2026-12-21
- <https://github.com/cloudflare/security-audit-skill> README L27 and L132: audit time and cost, accessed 2026-12-21
- [2026-12-super-board.md](2026-12-super-board.md): super-board details, read at `d0b7d5a`
