# pstack (poteto / Lauren Tan): official Cursor plugin and the pstack-claude port

All sources accessed 2026-12-21. Official repo pinned at `cursor/plugins@6e5454d` ([commit][s-head]); port pinned at `michael-denyer/pstack-claude@ef14a97` ([commit][p-head]). Nothing was installed or run. Labels: **Observed** (read in a source), **Inferred** (with confidence), **Implication** (what it means for us).

## Verdict

1. Worth installing the **official** plugin (`pstack@cursor-plugins`) for its on-demand investigation and proof skills: `/how`, `/why`, `/blast-radius`, `/interrogate`, `/correct`, `/create-verification-skill`, `/benchmark-checklist`. 59 of its 60 skills are typed-only, so it adds almost nothing to every session's context.
2. Skip `/poteto-mode` as a default driver. It duplicates ponytail (same laziness ladder) and mattpocock-skills (tdd, prototype, diagnosing-bugs, codebase-design). Its multi-model panels shrink to Claude-only in Claude Code. It cannot start from a `claude -p` prompt, so it does not fit an unattended run.
3. Avoid the third-party **pstack-claude port** as a daily install. It makes all 69 skills model-invocable and adds an `EXTREMELY_IMPORTANT` SessionStart hook that sends every multi-file task to poteto-mode. That would compete with ponytail and mattpocock-skills.

## Brief

| Field | Value |
|---|---|
| Official link | <https://github.com/cursor/plugins/tree/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack> ([README][readme]) |
| Claude Code tree (official) | `harness/pstack/claude-code`, a generated copy listed in the repo's Claude marketplace ([marketplace.json][market], [README L30][readme-cc]) |
| Port link | <https://github.com/michael-denyer/pstack-claude> ([README][p-readme]) |
| Author(s) | Lauren Tan ("poteto"; Cursor, React core team) ([manifest][manifest], [README L3][readme]). Port: Michael Denyer, a third party ([port plugin.json][p-manifest]) |
| Licence | MIT, both ([pstack/LICENSE][license], [port gh api: MIT][p-readme]) |
| Latest version + date | Official **0.15.51**, bumped 2026-12-04 in commit `aa9d1df` ([manifest][manifest], [commit][c1422]). No git tags; the version only lives in plugin.json. Port **v1.0.0**, released 2026-12-17 ([release][p-rel]). super-board's map says 0.15.17 / 0.9.82; both are stale ([map][sb-map]) |
| Last commit | `pstack/` path: 2026-12-04 (`aa9d1df`). Repo: 2026-12-20 (`6e5454d`). Port: 2026-12-19 (`ef14a97`) ([gh api commits, see Sources][s-head]) |
| Stars | cursor/plugins 26,883. That counts the whole multi-plugin repo, not pstack alone. Port 5,773, 2 open issues and 140 closed (`gh api`, 2026-12-21) |
| Install in Claude Code (official) | `/plugin marketplace add cursor/plugins` then `/plugin install pstack@cursor-plugins`. Auto-update is off for third-party marketplaces; turn it on in `/plugin` → Marketplaces, or run `claude plugin update pstack@cursor-plugins` ([README L21-28][readme-install]). Skills are namespaced, so it is `/pstack:poteto-mode` |
| Install (port) | `/plugin marketplace add michael-denyer/pstack-claude` then `/plugin install pstack@pstack-claude`. Needs Claude Code 2.1.292 or later. Alternative: `npx open-pstack --only claude` ([port README][p-readme]) |
| Port status | **Observed:** third-party, not by the author. The port pins upstream pstack at `b87eb86` (2026-12-07) ([upstream.json][p-upstream]). `gh api compare b87eb86...6e5454d` shows 0 changed files under `pstack/`, so it is **not behind** today. It adds about 30 declared "policy forks" ([forks.json][p-forks]) and bundles skills from cursor-team-kit and thermos ([upstream.json][p-upstream]). **Observed:** official Claude Code support arrived 2026-10-16 (#637, [commit][c637]). Before that, the port was the only route. The map's framing ("unofficial port") dates from that time |

## 1. What it does: skills grouped by job

**Observed:** the official Claude Code tree has **60 skills**: 36 workflow skills and 24 `principle-*` skills ([skills dir][cc-skills]). It also ships 2 subagents, `poteto-agent` and `comment-sicko` ([README L215-223][readme]). **Verified against the source, not the map:** super-board's map lists `deslop`, `thermo-nuclear-code-quality-review`, `make-pr-easy-to-review`, `fix-merge-conflicts`, `get-pr-comments`, `fix-ci` and `what-did-i-get-done` as pstack. They link to `cursor-team-kit/skills/…` ([map][sb-map]), and the README says they are "not shipped here" ([README L261-269][readme-notshipped]). `babysit` is a poteto-mode playbook, not a skill ([README playbooks][readme]). The port does ship those 7 plus babysit, thermos and thermo-nuclear-review, for **69** in total ([port skills][p-skills]).

| Job | Skills (official) |
|---|---|
| Router | `poteto-mode` (22 playbooks: investigation, bug fix, perf, hillclimb, runtime and trace forensics, feature, refactoring, prototype, visual parity, authoring a skill, eval, babysit, shipping, autonomous run, autopilot-full, autopilot-stack, session pickup, pause safely, multi-phase plan, worktree cleanup, opening a PR), `figure-it-out` (designs a playbook when none fits), `poteto-help` |
| Understand code | `how`, `why` (from commits and PR discussions), `teach` (how + why with diagrams), `recall` (rebuilds context from chat history) |
| Shape the ask | `in-your-own-words`, `sharpen`, `reframe` |
| Design | `architect` (caller usage, types, module shape first), `statechart` (TLA+ / Lean 4 → mermaid) |
| Parallel / multi-model | `arena` (N attempts, pick the best parts), `swarm` (N workers, one report), `interrogate` (adversaries break a diff; only run-proven findings survive) |
| Build / test | `tdd` (bug fix test-first, only when a cheap test path exists), `typescript-best-practices` |
| Review / risk | `blast-radius`, `benchmark-checklist`, `no-comments` (with the Comment Sicko subagent) |
| Verification harness | `create-verification-skill`, `maintain-verification-skill`, `create-formal-verification-skill`, `maintain-formal-verification-skill` |
| Learning loop | `reflect` (transcript → skill edits), `correct` (repeated mistakes → architecture, types, lint or test), `no-prose` (replace agent docs with checks; delete dead prose), `automate-me` (your own `-mode` skill), `show-me-your-work` (decision log as a TSV) |
| Writing / catch-up | `unslop`, `technical-writing`, `bro`, `ketchup`, `ketchup-video` |
| Setup / misc | `setup-pstack` (per-role models), `make-bot-ui` (Grok Bot webhook UI) |
| Principles (24) | laziness-protocol, foundational-thinking, redesign-from-first-principles, attack-the-premise, subtract-before-you-add, minimize-reader-load, outcome-oriented-execution, experience-first, exhaust-the-design-space, build-the-lever, model-the-domain, boundary-discipline, type-system-discipline, make-operations-idempotent, migrate-callers-then-delete-legacy-apis, separate-before-serializing-shared-state, prove-it-works, fix-root-causes, sequence-verifiable-units, test-behavior-not-implementation, explain-the-number, guard-the-context-window, never-block-on-the-human, encode-lessons-in-structure ([README L225-258][readme]) |

**Observed:** the README says there are no planning skills on purpose: "i don't believe in planning. the best spec is code" ([README L271-273][readme-plan]).

## 2. Interactive or unattended

- **Observed, asks or waits for a person:**
  - `setup-pstack` and `automate-me` use `AskQuestion` ([setup-pstack][sk-setup], [automate-me][sk-automate]).
  - `reflect` will "wait for approval before editing any skill" ([reflect L17][sk-reflect]).
  - `no-comments` will "Wait for interactive approval" on constraint comments ([no-comments L25][sk-nocomments]).
  - `interrogate` asks "when the intent is unclear" ([interrogate][sk-interrogate]).
  - `poteto-help` may ask one multiple-choice question ([poteto-help][sk-help]).
  - `create-verification-skill` and `create-formal-verification-skill` "interview the repo, not the user" and ask only what they cannot observe ([cvs L13][sk-cvs]).
  - `in-your-own-words`, `sharpen` and `reframe` are typed by a person by design.
- **Observed, built for unattended work:**
  - `poteto-mode` carries the principle "Never Block on the Human … Proceed, present the result" ([poteto-mode L70][sk-pm]).
  - It has autonomous-run, autopilot-full and overnight playbooks ([README][readme]).
  - The adapter says that in `-p` mode `AskUserQuestion` is absent, "so ask in plain text" ([adapter L10][adapter]).
- **Observed, an unattended blocker in Claude Code:** `poteto-mode` has `disable-model-invocation: true`. A stored prompt, a scheduled task or an orchestrated `claude -p` run gets "Skill pstack:poteto-mode cannot be used with Skill tool… Ask the user to run /pstack:poteto-mode themselves" (open issue [#1173][i1173]). **Inferred (medium):** a `-p` prompt that starts with the literal slash command, or an agent that `Read`s the SKILL.md as the adapter tells it to ([adapter L12][adapter]), may get around this. Not tested.
- **Observed, multi-model:**
  - `arena` defaults to Fable 5.2, Opus 5.5 and Gemini 4 Neon runners, plus a cross-vendor judge "never from the parent's vendor" ([arena L19, L30][sk-arena]).
  - `interrogate` reuses arena's fan-out ([interrogate][sk-interrogate]).
  - `blast-radius` suggests an arena for wide changes ([blast-radius][sk-blast]).
  - In Claude Code a `gemini-*` slug becomes "Omit `model` so the agent runs on the session model" ([adapter L36][adapter]). **Inferred (high):** panels become Claude-only, and arena's cross-vendor judge rule cannot hold.
- **Observed, Cursor-only:** Cursor Automations (the benny pack, `make-bot-ui` webhooks), Bugbot and Cursor cloud agents. Claude Code skips each with a one-line note ([adapter L59+][adapter], [README L289][readme]).

## 3. Fit for daily TS/Node work

- **For:**
  - Engineers who want deep, evidence-first investigation: `how`/`why` on an unfamiliar codebase, `blast-radius` on a risky diff, `benchmark-checklist` on a perf claim.
  - Teams that want repeated agent mistakes turned into lint or type checks (`correct`, `no-prose`).
  - `typescript-best-practices` targets `**/*.ts, **/*.tsx` ([frontmatter][sk-ts]) and grounds type-system discipline in syntax.
  - `create-verification-skill` says to prefer existing Playwright specs and tmux/PTY for CLIs ([cvs][sk-cvs]). That matches a CLI + Playwright stack.
- **Not for:**
  - People who want planning or ticketing (none ships).
  - People who want auto-triggered skills (59/60 are typed-only).
  - People who rely on cross-vendor review in Claude Code.
  - Small single-file edits. The port's own hook says to "work directly" for those ([session-start-context][p-ctx]).
- **Inferred (medium):** the value for this stack is about 8 on-demand skills. The other ~50 are style (principles, writing) that ponytail and mattpocock-skills already cover, or Cursor-shaped orchestration.

## 4. Overlap

| pstack | Same job elsewhere | Note |
|---|---|---|
| `principle-laziness-protocol`, `subtract-before-you-add`, `minimize-reader-load` | ponytail (core ladder) | Same idea: delete first, smallest change. Inferred (high): redundant |
| `no-comments` + Comment Sicko | ponytail "comment only the why" | pstack is an active comment strip-and-review pass; ponytail is a writing rule |
| `unslop`, `bro` | ponytail reply style | partial |
| `tdd` | mattpocock `tdd` | Both test-first. pstack's is bug-fix-only and skips when no cheap test path exists ([tdd][sk-tdd]) |
| poteto-mode bug-fix / perf / forensics playbooks | mattpocock `diagnosing-bugs` | same job |
| poteto-mode prototype playbook, `principle-exhaust-the-design-space` | mattpocock `prototype` | same job |
| `architect` | mattpocock `codebase-design` | both settle interface and module shape first |
| `principle-model-the-domain` | mattpocock `domain-modeling` | partial |
| poteto-mode feature playbook | mattpocock `implement` | same job |
| authoring-a-skill playbook, `no-prose` | mattpocock `writing-for-agents` | partial |
| opening-a-pr playbook, `technical-writing` | mattpocock `pr` | same job |
| `in-your-own-words`, `sharpen`, `reframe` | mattpocock `grilling` | pstack restates and rewrites; grilling questions the user |
| `interrogate`, `blast-radius` | built-in `/code-review`, mattpocock `code-review`, `ponytail-review` | pstack needs each finding proven by a run. The others report reasoned findings. Complementary rather than identical |
| port-only `deslop` | built-in `/simplify` | both clean up code. Official pstack does not ship `deslop` |
| babysit playbook, shipping, port-only `fix-ci` / `get-pr-comments` / `fix-merge-conflicts` | built-in `/steward`, `/ship` | same job: drive a PR to merge |
| — | built-in `/security-review` | not found in pstack's skill list (checked: [skills dir][cc-skills]) |
| — | mattpocock `to-spec`, `to-tickets`, `triage` | no pstack equivalent (no planning, by design) |
| No overlap found | — | `how`, `why`, `teach`, `recall`, `correct`, `create/maintain-verification-skill`, formal verification, `statechart`, `benchmark-checklist`, `show-me-your-work`, `ketchup` |

## 5. Requirements

- **Cursor vs Claude Code:**
  - The official Claude Code copy is generated from the Cursor source. Each skill tells the agent to read an adapter doc "once per session" and map Cursor names at runtime: `Task`→`Agent`, `readonly`→`Explore`, `environment: cloud`→worktree, `.mdc` rules→`CLAUDE.md` ([adapter][adapter]).
  - The port translates before install instead, so it avoids that runtime mapping ([port README][p-readme]).
  - The model rule goes to `~/.claude/rules/pstack-models.md` ([README L30][readme-cc]).
- **Models:**
  - Defaults are Opus 5.5 xhigh for code, prose and judgment. Fable 5.2 runs only when named, or after two failed Opus runs. The panel is Fable 5.2 / Opus 5.5 / Gemini 4 Neon ([README L43][readme-defaults]).
  - In Claude Code, non-Claude seats run on the session model ([adapter L36][adapter]). No Codex or Gemini CLI or key is used by the official Claude Code tree (inferred, high, from the adapter mapping).
- **Tools:**
  - `statechart` needs Lean 4/Lake, Java (TLC), Node, and `mise` for lookups ([statechart][sk-statechart]).
  - `make-bot-ui` needs a Grok Bot and Tailscale ([README][readme]).
  - `ketchup-video` renders video; its tool was not checked.
  - `why` and the shipping playbooks rely on `gh`/git history (inferred, high).
- **API keys:** none for the core skills (inferred, medium, from the adapter's "skip" rule for Cursor-only secret requests).

## 6. Context cost

- **Observed, official:** 59 of 60 SKILL.md files set `disable-model-invocation: true`; only `setup-pstack` (~300-character description) is model-invocable (frontmatter of all 60 files in [skills dir][cc-skills]). Claude Code docs: with that flag the "Description [is] not in context, full skill loads when invoked" ([Claude Code skills docs][cc-docs]). The official tree ships no hooks (dir listing: `.claude-plugin, LICENSE, README.md, agents, docs, plugin.json, skills`).
  - **Inferred (high):** near-zero standing cost. The upstream rationale is in #1318: "keep descriptions out of every session's skill list" ([#1318][i1318]).
- **Observed, when invoked:**
  - `poteto-mode` SKILL.md is 11.4 KB, plus a playbook, the adapter doc and the principles index.
  - All 60 files total about 190 KB.
  - **Inferred (medium):** about 4-6k tokens per poteto-mode start.
- **Observed, port:**
  - All 69 skills are model-invocable (24 principles are `user-invocable: false`, which keeps their descriptions in context per the docs).
  - The descriptions total 15,015 characters ([port skills][p-skills]). **Inferred (medium):** about 3.5-4k tokens in every session.
  - A SessionStart hook on `startup|resume|clear|compact` injects an `<EXTREMELY_IMPORTANT>` block routing multi-file, design and bug tasks to poteto-mode ([hooks.json][p-hooks], [session-start-context.md][p-ctx]).

## 7. Evidence from users

Open issues on cursor/plugins that touch the Claude Code path:

- [#1173][i1173]: poteto-mode cannot start from stored prompts, scheduled tasks or `claude -p`.
- [#1270][i1270]: the `poteto-agent` frontmatter holds a Cursor model slug, so Claude Code runs it "on a fallback model" (Opus 5, not 5.5).
- [#1557][i1557]: generated `agents/*.md` miss the adapter line. Subagents search `~/.cursor/plugins/` and get unmapped skill calls.
- [#1580][i1580]: `worktree-audit.sh` looks only in `~/.cursor/projects`, so in Claude Code an in-use worktree can be marked `safe` to delete.
- [#1502][i1502]: bugbot-triage asks the user, which autopilot's worker rules forbid.
- [#1553][i1553] (Cursor on Windows): the agent reports pstack "not installed" even though it is.

Port: 2 open issues, 140 closed. [#674][p674] is about omp, not Claude Code: agents lacking `tools` frontmatter get only a `yield` tool. Nothing in the port's open issues reports Claude Code breakage (checked: `gh issue list` on the port). Upstream also has 24+ open pstack issues on statechart, reframe and others ([gh search][i-search]).

**Implication:** the multi-agent paths (poteto-agent spawns, worktree cleanup, autopilot) have known Claude Code gaps. The single-session skills (`how`, `why`, `blast-radius`, `correct`, `tdd`) have no reported breakage.

## Detailed: ideas worth borrowing for an unattended coding factory

- **`correct`, a lesson ladder** ([correct][sk-correct]). A mistake class "counts once it has happened twice". Fix it at the highest level: architecture → types → a lint "whose error names the fix" → test → docs last. "Prove each new check fails on a real past mistake." Keep a table pairing each rule with what enforces it. A rule that is "already there and nothing enforces it" is a repeat. Implication: this maps straight onto lightsout's revert and held-task data. Each repeated failure class should leave a check, not a CLAUDE.md line.
- **`no-prose`** ([README][readme]): replace enforceable agent-doc claims with code, types, lints or tests, then delete prose that fails blinded ablation. Implication: a periodic factory task to prune prompt and rule bloat, with an eval showing nothing regressed.
- **`blast-radius`, proof levels** ([blast-radius][sk-blast]). Levels 1-5 run from "You said so. Worthless" to "reproduced in the running app". Find "the one fact it's safe because of" and prove it by running code. Implication: a reviewer-stage rubric. Require a level ≥4 proof for the safety claim in any PR the factory merges.
- **`interrogate`** ([interrogate][sk-interrogate]): adversaries in separate worktrees; a finding survives only if a rerun of its command shows the failure. Implication: cuts reviewer false positives. This fits a factory better than reasoned review comments.
- **`create-verification-skill`** ([cvs][sk-cvs]): a per-project `verify-<app>` skill with Launch, Doctor (read-only "is this instance worth driving?"), Drive, Evidence, Cleanup ("kill what you started"; evidence survives teardown). It proves itself end to end before handing over, and `maintain-verification-skill` repairs drift. Implication: a template for the per-Target evidence step the factory needs before merge.
- **`show-me-your-work`** ([smyw][sk-smyw]): an append-only TSV (`ts, phase, decision, why, evidence, result`) with evidence as a pointer, never prose. The run audits the log against its own transcript at the end. Implication: a cheap, diffable decision trail per Task.
- **`benchmark-checklist` / `explain-the-number`**: vet any measured number (limiter, repeat runs, end-to-end relevance) before acting on it. Implication: useful for lightsout's bench and report commands.
- **`attack-the-premise`** ([poteto-mode L42][sk-pm]): after two fixes sharing one premise fail the same gate, test the premise before a third fix. Implication: a natural rebuild-cap rule.

## Sources

All accessed 2026-12-21.

[s-head]: https://github.com/cursor/plugins/commit/6e5454d3122958dd6a90e7299668a37cf2440ec3
[readme]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack/README.md
[readme-install]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack/README.md#L21-L28
[readme-cc]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack/README.md#L30
[readme-defaults]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack/README.md#L43
[readme-notshipped]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack/README.md#L261-L269
[readme-plan]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack/README.md#L271-L273
[manifest]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack/.cursor-plugin/plugin.json
[market]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/.claude-plugin/marketplace.json
[license]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack/LICENSE
[cc-skills]: https://github.com/cursor/plugins/tree/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills
[adapter]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack/docs/harness/claude-code.md
[c637]: https://github.com/cursor/plugins/commit/182f2ce414e83224915c190d2f63239c1608d0a5
[c1422]: https://github.com/cursor/plugins/commit/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb
[sk-pm]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/poteto-mode/SKILL.md
[sk-arena]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/arena/SKILL.md
[sk-interrogate]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/interrogate/SKILL.md
[sk-blast]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/blast-radius/SKILL.md
[sk-correct]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/correct/SKILL.md
[sk-reflect]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/reflect/SKILL.md
[sk-cvs]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/create-verification-skill/SKILL.md
[sk-smyw]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/show-me-your-work/SKILL.md
[sk-tdd]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/tdd/SKILL.md
[sk-setup]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/setup-pstack/SKILL.md
[sk-automate]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/automate-me/SKILL.md
[sk-help]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/poteto-help/SKILL.md
[sk-nocomments]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/no-comments/SKILL.md
[sk-ts]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/typescript-best-practices/SKILL.md
[sk-statechart]: https://github.com/cursor/plugins/blob/6e5454d3122958dd6a90e7299668a37cf2440ec3/harness/pstack/claude-code/skills/statechart/SKILL.md
[p-head]: https://github.com/michael-denyer/pstack-claude/commit/ef14a979d2c0769e98d11ec2d45ac0a41ceaea6c
[p-readme]: https://github.com/michael-denyer/pstack-claude/blob/ef14a979d2c0769e98d11ec2d45ac0a41ceaea6c/README.md
[p-manifest]: https://github.com/michael-denyer/pstack-claude/blob/ef14a979d2c0769e98d11ec2d45ac0a41ceaea6c/plugins/pstack/.claude-plugin/plugin.json
[p-rel]: https://github.com/michael-denyer/pstack-claude/releases/tag/v1.0.0
[p-upstream]: https://github.com/michael-denyer/pstack-claude/blob/ef14a979d2c0769e98d11ec2d45ac0a41ceaea6c/tools/upstream.json
[p-forks]: https://github.com/michael-denyer/pstack-claude/blob/ef14a979d2c0769e98d11ec2d45ac0a41ceaea6c/tools/forks.json
[p-skills]: https://github.com/michael-denyer/pstack-claude/tree/ef14a979d2c0769e98d11ec2d45ac0a41ceaea6c/plugins/pstack/skills
[p-hooks]: https://github.com/michael-denyer/pstack-claude/blob/ef14a979d2c0769e98d11ec2d45ac0a41ceaea6c/plugins/pstack/hooks/hooks.json
[p-ctx]: https://github.com/michael-denyer/pstack-claude/blob/ef14a979d2c0769e98d11ec2d45ac0a41ceaea6c/plugins/pstack/hooks/session-start-context.md
[p674]: https://github.com/michael-denyer/pstack-claude/issues/674
[i1173]: https://github.com/cursor/plugins/issues/1173
[i1270]: https://github.com/cursor/plugins/issues/1270
[i1318]: https://github.com/cursor/plugins/issues/1318
[i1502]: https://github.com/cursor/plugins/issues/1502
[i1553]: https://github.com/cursor/plugins/issues/1553
[i1557]: https://github.com/cursor/plugins/issues/1557
[i1580]: https://github.com/cursor/plugins/issues/1580
[i-search]: https://github.com/cursor/plugins/issues?q=is%3Aissue+is%3Aopen+pstack
[cc-docs]: https://code.claude.com/docs/en/skills
[sb-map]: https://erictechpro.github.io/super-board/pstack/

- Official plugin: [README][readme], [Cursor manifest][manifest], [Claude marketplace][market], [LICENSE][license], [Claude Code skills tree][cc-skills], [Claude Code adapter][adapter], [Claude Code install commit #637][c637], [0.15.51 commit][c1422], repo head [6e5454d][s-head]
- pstack guide (10 chapters): <https://github.com/cursor/plugins/tree/6e5454d3122958dd6a90e7299668a37cf2440ec3/pstack/docs/guide> (01-setup … 10-recipes-and-pitfalls). Listed, not read in full
- Skills read: [poteto-mode][sk-pm], [arena][sk-arena], [interrogate][sk-interrogate], [blast-radius][sk-blast], [correct][sk-correct], [reflect][sk-reflect], [create-verification-skill][sk-cvs], [show-me-your-work][sk-smyw], [tdd][sk-tdd], [setup-pstack][sk-setup], [automate-me][sk-automate], [poteto-help][sk-help], [no-comments][sk-nocomments], [typescript-best-practices][sk-ts], [statechart][sk-statechart]. Frontmatter of all 60 (official) and 69 (port) skill files was read
- Port: [README][p-readme], [plugin.json][p-manifest], [v1.0.0 release][p-rel], [upstream.json][p-upstream], [forks.json][p-forks], [skills][p-skills], [hooks.json][p-hooks], [session-start-context.md][p-ctx], [#674][p674], head [ef14a97][p-head]
- Issues: [#1173][i1173], [#1270][i1270], [#1318][i1318], [#1502][i1502], [#1553][i1553], [#1557][i1557], [#1580][i1580], [open pstack issues][i-search]
- Claude Code docs on skill invocation: [skills][cc-docs]
- Secondary, used only to find sources: [super-board pstack map][sb-map]. It also cites <https://flaviocopes.com/pstack/> and poteto's X post "The Complete Guide to pstack Pt. 1". Neither was read: a web search for the article returned nothing, and the primary sources covered every field
- Repo metadata (stars, dates, issue counts, compare `b87eb86...6e5454d` = 0 files under `pstack/`): `gh api` on 2026-12-21
