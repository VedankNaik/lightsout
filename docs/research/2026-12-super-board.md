# super-board (EricTechPro/super-board)

Source: <https://github.com/EricTechPro/super-board>. Read on 2026-12-21 at commit `d0b7d5a6850614ca809477c1af43d5d7da408726` on `main` ([commit][head]). Every link below is pinned to that commit. Repo metadata comes from `gh api repos/EricTechPro/super-board` on the same day. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md). I read the README, the how-it-works doc, the orchestrator, build, QA and review skills, the decision policy, the Block template, the merge gate, the approval checker and the calibration reference. I did not run it.

**Branches.** `main` is the product. The three other branches are older side work: `security-skills` and `feat/skill-map-routes-map` are 2 and 6 commits ahead and 11 behind, and their security skill is already on `main`. `risk-door-blast-radius` is 3 commits of PR-body wording, 12 behind. This note covers `main`.

**Site.** <https://erictechpro.github.io/super-board/> (read 2026-12-21) is a static copy of the repo's `diagrams/` folder. The Pages workflow copies the files and stamps the version ([pages.yml][pages]). The landing page and every subpage match the repo files except for that stamp. The pstack, Matt Pocock, Impeccable and security-audit pages map other people's skill packs. The landing page is behind the README: it says "8 skills (3 the board runs)" and that `pr-security-review` runs inside Review, but the README says 9 and 4, and puts it in QA. Two pages add something: the [setup simulator][site-onboard] (`diagrams/onboarding/index.html`) and the [writing standard][site-writing] (`diagrams/writing-standard/reference.html`). Their points are folded in below.

## 1. Summary

- super-board is a pack of Claude Code skills, scripts, one dynamic workflow and guard hooks. It drains a GitHub Project (v2) board: each `Ready` card goes Build → QA → Review, and the merge gate squash-merges it when the evidence holds. The board's columns are the only state ([how it works][hiw-state]).
- Its strongest part is the **merge gate**. It takes a directory lock, checks the PR head is the commit the Reviewer reviewed, merges the current base into a scratch worktree, runs the project's `verify_commands` there, and merges with `--match-head-commit`. It applies a merge policy: money, auth, destructive schema, or more than 400 changed lines go to a person ([gate header][gate-why], [exit codes][gate-exits], [policy][hiw-policy]).
- Its second strongest part is **head-bound human approval on the ticket**. The gate prints an `approval-request:` line holding the repo, PR, full head SHA and a sha256 of the human steps. A `done` comment counts only if it comes after that request, from a GitHub `User` (not `Bot`) with current write, maintain or admin permission, and the head still matches ([approval.py][appr-validate], [Block template → Resume][bt-resume]).
- Lanes never ask a question. A worker settles a fork by a four-rung **decision ladder** (acceptance criteria → repo precedent → smallest blast radius → human gate) and records each rung-3 choice in a `--- decision ---` commit trailer ([ladder][dp-ladder], [trailer][dp-record]).
- Gaps for us: there is no sandbox. Lanes run as the user's OS account and `gh` token, and the docs say so. The only thing stopping an agent from typing the human's `done` is an instruction. The Gate is the project's own test suite, which the Builder and the Tester can both edit. There are no sealed tests and no money cap ([trust boundary][bt-trust], [headless][rw-headless], [QA pushes fixes][qa-push]).

## 2. Dimensions

### Intake

- Cards on a GitHub Project with seven fixed columns: `Backlog, Ready, Building, QA, Review, Blocked, Done`. A person moves cards to `Ready` ([setup notes][hiw-setup]).
- `/super-board lint` flags vague acceptance criteria and runs `grilling` on ambiguous tickets while a person is present, before the loop starts ([decision policy][dp-panel]).
- `/super-collect` reads Sentry, PostHog, unboarded issues, recurring PR problems and architecture. One verifier checks each finding, and the result is a findings doc for `/to-spec` and `/to-tickets`. 1–5 tickets go to `/implement-spec`, 6 or more to `Backlog` ([skills][hiw-skills]).
- Labels route a card: `qa` skips Building (test what exists). `bug`, `feature` and no label go through Building ([labels][hiw-labels]).

### Stages, roles and Task states

- Lanes: **super-build** (worktree, smallest safe change, tests, draft PR), **super-qa** (tests per acceptance criterion, a test-gap check, screenshots and logs on the PR, `pr-security-review`), **super-review** (own hypotheses, re-runs the Tester's tests, merges through the gate) ([skills table][hiw-skills]).
- Each lane runs only if the previous one returned `advanced`. A failure bounces the card to `Ready`, and the next wave rebuilds it with the comments as context ([patterns][hiw-patterns]).
- The Task state is the board column. `Blocked` is "an exit ramp, not a workflow step", and every move into it needs the full Block template ([Block template][bt-when], [hard rule][bt-hard]).
- Waves are sized by the dependency graph. Every `Ready` card whose `## Blocked by` issues are all closed goes in the wave. An unreadable dependency line is flagged, never treated as free ([waves][hiw-waves]).
- Before each wave the planner sorts cards into five lists: `sweep` (Blocked cards whose blockers closed → Ready), `stranded` (Building with no claim → Ready, branch kept), `resume` (🙋 cards with a valid `done`), `refreshApproval` (head changed while Blocked → Review for a fresh request) and `flag` ([run.md][run-lists]).

### Asking a human, pausing and resuming

- **No question mid-run.** "Nothing in a lane may ask the user a question: the run is unattended, and a skill that waits is a skill that hangs" ([lanes][hiw-noask]). The interactive skills (`grilling`, `shape`, `clarify`) are banned in lanes. A worker that wants one has found a ticket that needed a human before the loop ([decision policy][dp-panel]).
- **The decision ladder** settles forks without asking: (1) acceptance criteria, (2) repo precedent, (3) smallest blast radius: fewest files, no new public surface, revertable by dropping one commit, (4) human gate: stop, label `human-gated`, keep the worktree, exit non-zero ([ladder][dp-ladder], [hard gates][dp-gates]).
- **Hard human gates** are listed: production deploy, destructive DB change, auth, secrets or permissions not authorised by the issue, unclear "fixed", a broken public contract, and the self-review's Spec axis finding an unmet acceptance criterion ([hard gates][dp-gates]).
- **Where the question goes.** On the issue and the PR, as a fixed template: reason emoji, `Why blocked`, `Evidence`, `Checked`, `What blocks`, `Why I (bot) cannot decide`, a `To unblock` checklist, `Owner` (never "someone") and a machine line `blocked-by:` ([template][bt-template], [reason emoji][bt-emoji]).
- **How it resumes.** There are three ways:
  - Blocked on other cards: the sweep moves the card back to `Ready` once its `blocked-by:` issues close ([sweep][bt-sweep]).
  - 🙋 "needs you" (a policy hold or a human-only command): a trusted human comments `done` after the pinned request. The planner verifies identity, permission and head, and the Reviewer re-runs the gate, which re-verifies against the base before merging ([resume][bt-resume]).
  - Anything else (❓ ambiguity, credentials, design): a person fixes it and drags the card to `Ready`. "A bare `done` does not automate them" ([approval request][bt-approval]).
- **No answer is read.** A ❓ block gets no typed answer. The person edits the ticket and moves the card. There is no timeout on any block.

### Sandbox and isolation

- One git worktree per lane under `.claude/worktrees/`, enforced by a hook ([guards][readme-guards]).
- No container or VM. The default backend runs lanes as in-session workflow agents with the session's permissions. Headless `--permission-mode bypassPermissions` is advised "only in an isolated container or VM" ([run-workflow][rw-headless]). The legacy dispatcher runs `claude -p --dangerously-skip-permissions --max-turns 250` ([super-build][sb-legacy]).
- Guard hooks: no worktrees outside `.claude/worktrees/`, no reading dotenv, SSH key or credential files, no live-looking API keys written to files, no deletes outside the project, and an opt-in block on pushes to the base branch ([guards][readme-guards]).

### Trust boundaries

- Agents and the merge gate share one `gh` token. The docs are honest about it: "GitHub cannot distinguish a person from an agent using that person's token; agents must never write the human's `done` response" ([trust boundary][bt-trust]). This is Fusion's failure, written down as a rule instead of prevented.
- The approval checker itself is careful. It is read-only and makes no GitHub writes ([approval.py][appr-head]). The `done` must be the whole comment body and unedited. It must reply to the same source as the request, come from a `User` with current write permission looked up fresh, and match a request whose head and scope hash equal the current ones. An edited request, two requests in the same second, or any unreadable evidence holds ([validate][appr-validate]).
- Labels "never authorize a merge"; they are display only ([approval.py][appr-head]).

### Caps

- `rebuild_cap` (bounces before a card goes Blocked). It counts only failures on the same lane with the same `root-cause-hash:` (12 hex chars of a sha256) ([run.md][run-hash], [config][hiw-config]).
- A usage guard launches no new wave at `usage_pause_pct` (default 95%) of the 5-hour or weekly Claude window. It reads what the status line recorded and never halts on an unknown reading ([usage guard][hiw-usage]).
- A GitHub budget: a 120 s tick floor on the legacy backend (about 3.1k of 5k GraphQL points an hour), and a per-worker soft cap of 150 `gh` calls ([safety][hiw-safety], [gh-guard][gh-guard]).
- Worker-storm gates on the legacy backend: orphan scan, in-flight lockfile, an atomic assignee claim before spawning, `max_workers` (default 3) and a quota floor ([safety][hiw-safety]).
- No USD or token cap per Task.

### Verification independent of the worker

- **Merge gate**, outside the lane's judgement: lock, head pinned to the reviewed SHA, current base merged in a scratch worktree, `verify_commands` run, then `--match-head-commit`. Exit codes route the card: 2 or 5 back to Build for a rebase pass, 6 (head moved) back to Review, 7 or 8 to 🙋 Blocked ([exit codes][gate-exits]). It exists because of a measured failure: PR #89 read `MERGEABLE/CLEAN` but failed `tsc` against the current base ([gate header][gate-why]).
- Missing `verify_commands` halts with exit 9; "this gate invents none" ([gate header][gate-why]). But the commands run the Target's own tests, which the PR may have changed. Nothing seals them.
- **Reviewer independence by order.** The Reviewer reads the acceptance criteria and the raw diff and writes 2–4 hypotheses *before* reading the Builder's summary: "A claim is a lead, not evidence" ([review flow][rv-flow]).
- **Review remembers.** A re-review first checks every finding in the last report by id, with `file:line` proof, before any fresh pass ([review remembers][rv-remember]).
- **Test-gap ledger.** QA maps each acceptance criterion to the asserting `file:line` at unit, component and e2e, or `none`. On auth, money, data-loss or security changes, a read-only sub-agent given only the criteria and the diff range does it, so it isn't anchored on the Builder ([test-gap][qa-gap]).
- Weak spots: QA may push tests and fixes to the Builder's branch ([QA][qa-push]), and the Reviewer re-runs "the EXACT command from Tester's PR `Local tests:` line" ([rerun][rv-rerun]). The Tester picks what the Reviewer verifies.

### Delivery

- The Builder agent opens the draft PR itself, not the harness ([skills][hiw-skills]).
- The merge gate squash-merges with a subject and body from the PR ([gate usage][gate-why]).
- Onboarding's recommended branch setup on a repo with no staging is "Create staging from main (nothing goes live until you move it to main)". With it, auto-merges land on `staging` and a person promotes them. The same step offers to add `Bash(gh pr merge:*)` and the merge gate to the allowlist ([setup simulator][site-onboard]).
- The PR body follows a fixed shape ([writing standard][site-writing]):
  - a status line first (`⏳ In review · round 1 · ✅ 2/3 AC · Closes #790`);
  - an acceptance-criteria checklist where each item carries a proof line (`↳ upload-size.spec.ts:14`). An unchecked item means "not verified", with a reason and an owner;
  - a lane timeline, before and after screenshots pinned to a SHA, and a one-line Risk level.
- Merge policy, enforced in the gate: auto by default, up to `auto_max_lines` (400). Money, auth and destructive schema (found by labels, path globs and keywords in added lines) or a bigger diff exit 7 to a person. Additive migrations run only on allowed environments (default test and staging), never live ([policy][hiw-policy]).

### State and resume across restarts

- The board is the state. Every agent re-reads it, so a run survives Ctrl-C, restarts and rate-limit pauses, and `/super-board run <slug>` picks up from each card's column ([how it works][hiw-state]).
- `/super-board stop` posts a "stopped mid-flight" comment with lane, last commit and a resume hint, releases the assignee claim and kills workers. A card stranded in Building returns to `Ready` with its branch kept ([stop][hiw-stop]).

### Agents and models

- A cheap router (Haiku 4.5) grades each card easy, medium or hard. The run flag maps grades to Sonnet 5.5, Opus 5.5 or the session model. `--low` and `--high` shift the ladder, and `--codex` runs every lane on Codex GPT models ([models][readme-models]).
- Lanes call skills from mattpocock/skills, ponytail, impeccable and others by name. "Without that pack a worker fails when it reaches for one" ([limits][hiw-limits]).
- Optional post-run "calibration" hands a receipt of verified merges to an already installed `calibrate` skill that may edit listed skill files. It is off by default and the pack bundles no such skill ([calibration][cal]).

### License, maturity and activity

- MIT. 919 stars, 232 forks, 43 open issues. Created 2026-05-24, last push 2026-10-29. `VERSION` says 3.3.0; the newest GitHub release is v3.1.2 (2026-10-12).
- Two contributor accounts (`EricTechPro` 91 commits, `EricTechService` 26). It is promoted through a YouTube channel and a paid Skool community ([readme][readme-top]).
- Tests are offline bash and Python (`tests/`), plus behavioural evals for `claude plugin eval` (`evals/`). The docs cite dated incidents from real boards (2026-08-20 twice, 2026-10-04) as the reason for each rule.

## 3. Mapping to our gaps

| Gap | Verdict | Why |
|---|---|---|
| `ticket` Ask channel | **Half fills, for approvals only.** | The question goes on the ticket in a strong, standard shape ([template][bt-template]). For a 🙋 hold, a `done` comment resumes the card safely, bound to the head ([resume][bt-resume]). Free-text questions (❓) don't resume on a reply: a person edits the ticket and drags the card back. No timeout. |
| A Gate the agent cannot touch | **Doesn't fill.** | The gate is outside the agent's judgement but runs the Target's own tests on a branch the agent wrote. It confirms ADR 0014 and 0015 (verify against the current base, in a fresh checkout, then merge the exact head). |
| Assumption log | **Prompted, not enforced.** | The `--- decision ---` trailer is required for rung-3 forks only by instruction ([trailer][dp-record]). It sits in commit messages, not the PR body. |
| Harness-opened draft PRs | **Challenges.** | The Builder agent opens its own draft PR. |
| Task states | **Confirms states kept on the ticket.** | Seven columns plus a machine line (`blocked-by:`) on each block. Close to ADR 0010. |
| Plan gate before build | **Doesn't fill.** | No plan approval. Ambiguity is caught before `Ready` by `lint` with a person present. |
| Timeout policy | **Doesn't fill.** | Blocks wait forever. |
| Caps that don't burn while waiting | **Confirms.** | A Blocked card holds no worker. The usage guard is a new kind of cap: it pauses on the plan's usage window, not on money. |
| Held PR release | **Fills.** | Our held PRs wait for a person to merge them by hand. super-board's `done` approval lets the next round re-verify and merge, with the head and the scope pinned ([approval.py][appr-validate]). |

## 4. Ideas worth borrowing, ranked

1. **Head-bound `done` approval for held PRs.** When a Task is held, lightsout posts a request holding the PR, the full head SHA and a hash of the hold reasons. The next `watch` round treats a later, unedited `done` from a `User` with current write permission as approval, re-runs the fresh check against the current base, and merges with `--match-head-commit`. A changed head voids it ([approval.py][appr-validate], [resume][bt-resume]). Since our agents use the human's token too, pair it with something an agent can't fake; at minimum, the agent's environment must not carry the token lightsout comments with. Small.
2. **A size cap in the merge hold.** Hold any PR over N changed lines (super-board uses 400, with excluded globs), next to our path `hold` list ([policy][hiw-policy]). Small.
3. **The decision ladder as the Intent check's rubric.** "Acceptance criteria → repo precedent → smallest blast radius → ask" is a concrete test for assume-or-ask. Rung 3 defines "smallest" as fewest files, no new public surface, and revertable by one commit ([ladder][dp-ladder]). Small.
4. **The Block template as our question shape.** `Why blocked`, `Evidence`, `Checked`, `What blocks`, `Why I cannot decide`, `To unblock` checklist, `Owner`, then one machine line. It adds `Checked` and `Owner` to Kumar's shape ([template][bt-template]). Small.
5. **Review remembers.** On a repair round, the reviewer first checks each prior finding by id with `file:line` proof, then does a fresh pass ([review remembers][rv-remember]). Fits ADR 0016's reviewer once repairs loop. Small.
6. **Hypotheses before the summary.** The reviewer writes what must be true and where it would break before reading the Builder's account ([review flow][rv-flow]). One prompt paragraph.
7. **A root-cause hash on repair rounds.** Stop early when two rounds fail for the same reason, instead of spending every `repairRounds` ([run.md][run-hash]). Small.
8. **An acceptance-criterion → test ledger** in the PR body, next to the mutation score ([test-gap][qa-gap]). Medium; it needs a reader to fill it. A cheaper first step is the writing standard's checklist: one line per criterion with a `file:line` proof, or "not verified: <reason> · <owner>" ([writing standard][site-writing]).
9. **Auto-merge into a staging branch, not production.** One Target setting (the merge base) limits the damage an auto-merge can do, and a person promotes to `main` ([setup simulator][site-onboard]). It costs nothing in our code if `base` already allows it; it belongs in the Target setup docs.

Not worth borrowing:

- **One token for agents and approvals**, guarded by an instruction ([trust boundary][bt-trust]).
- **Letting the Tester pick the command the Reviewer re-runs** ([rerun][rv-rerun]).
- **Agent-opened PRs** and **a pack that fails when an outside skill pack is missing** ([limits][hiw-limits]). ADR 0013 already chose otherwise.

## 5. Leads

- `skills/super-board/references/run.md` (822 lines) and `scripts/super-board-run.sh` hold the full lane contract and the legacy dispatcher. I read them only in parts.
- `scripts/super-board-merge-policy.py`: how money and auth are found from added-line keywords, and how many false positives that gives.
- The usage guard reads the Claude status line (`super-board-usage.sh record`). It's a way to pause on plan limits that lightsout could copy for subscription users.
- `evals/`: behavioural evals (`review-remembers`, `test-gap`, `ponytail-overengineering`) graded by `claude plugin eval`. A model for evaluating our own prompts.
- The YouTube walkthrough "I Built a Self-Improving Software Factory". I didn't watch it.

[head]: https://github.com/EricTechPro/super-board/commit/d0b7d5a6850614ca809477c1af43d5d7da408726
[readme-top]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/README.md#L1-L28
[readme-guards]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/README.md#L147-L160
[readme-models]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/README.md#L162-L179
[hiw-state]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L9-L19
[hiw-labels]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L68-L71
[hiw-setup]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L73-L88
[hiw-skills]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L90-L101
[hiw-stop]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L115-L118
[hiw-waves]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L122-L126
[hiw-usage]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L128-L131
[hiw-noask]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L139-L142
[hiw-patterns]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L159-L174
[hiw-safety]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L192-L210
[hiw-policy]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L218-L237
[hiw-config]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L239-L267
[hiw-limits]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/docs/super-board/README.md#L319-L327
[dp-panel]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-build/references/decision-policy.md#L11-L17
[dp-ladder]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-build/references/decision-policy.md#L145-L162
[dp-record]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-build/references/decision-policy.md#L180-L198
[dp-gates]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-build/references/decision-policy.md#L200-L222
[bt-when]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/block-template.md#L1-L11
[bt-sweep]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/block-template.md#L12-L19
[bt-template]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/block-template.md#L21-L52
[bt-emoji]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/block-template.md#L77-L92
[bt-approval]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/block-template.md#L142-L151
[bt-resume]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/block-template.md#L152-L165
[bt-trust]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/block-template.md#L166-L171
[bt-hard]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/block-template.md#L172-L174
[appr-head]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/scripts/super-board-approval.py#L1-L6
[appr-validate]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/scripts/super-board-approval.py#L77-L133
[gate-why]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/scripts/super-board-merge-gate.sh#L1-L68
[gate-exits]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/scripts/super-board-merge-gate.sh#L70-L95
[gh-guard]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/scripts/super-board-gh-guard.sh#L1-L23
[run-lists]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/run.md#L698-L720
[run-hash]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/run.md#L726-L740
[rw-headless]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/run-workflow.md#L360-L368
[sb-legacy]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-build/SKILL.md#L114-L122
[rv-flow]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-review/SKILL.md#L55-L63
[rv-remember]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-review/SKILL.md#L188-L220
[rv-rerun]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-review/SKILL.md#L321-L330
[qa-gap]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-qa/SKILL.md#L481-L495
[qa-push]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-qa/SKILL.md#L645-L652
[pages]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/.github/workflows/pages.yml#L40-L53
[site-onboard]: https://erictechpro.github.io/super-board/onboarding/
[site-writing]: https://erictechpro.github.io/super-board/writing-standard/
[cal]: https://github.com/EricTechPro/super-board/blob/d0b7d5a6850614ca809477c1af43d5d7da408726/skills/super-board/references/calibration.md#L1-L30
