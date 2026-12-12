# 100x Engineer Skill (DeadInternetStudios/100x-engineer-skill)

Source: <https://github.com/DeadInternetStudios/100x-engineer-skill>. Read on 2026-12-12 at commit `43be298972a2eb015afd6383a68b1c179d36636b` ([commit][head]), the merge of PR #88 that day. Every code and doc link below is pinned to that commit. Repo metadata comes from `gh api repos/DeadInternetStudios/100x-engineer-skill`, `/releases`, `/contributors` and `/commits/HEAD` on the same day. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md). I read the README, the pipeline, verification and design docs, the main `100x` skill and its references on asking, unattended runs, trust, the prompt, must-not-break, ship and finish, the judge, overnight, adhd and standalone `prove-it` skills, both plugin manifests, and the code in `lib/` for finish, review triage, must-not-break, the ledger and the signing of tool output. Nothing was cloned, installed or run. Every claim comes from reading files with `gh api`. "Enforced" means the `100x` CLI acts on it. "Prompted" means the agent is asked and nothing checks.

## 1. Summary

- **What it is:** a suite of 13 `SKILL.md` skills plus a Node CLI called `100x`. You start it in your own agent chat with `/100x <brief>`. The agent runs an eight-stage pipeline: core, build, depth, polish, must not break, review, ship, finish ([SKILL.md][skill-pipeline], [README][readme-steps]). It isn't a factory. There is no daemon, no ticket intake and no harness around the agent. The agent drives everything, and the CLI keeps the books.
- **Built for prototypes, not tickets.** The skill's own words: "One thread, one run, one prototype worth keeping", built for an owner who "opens it cold" in the morning ([SKILL.md][skill-stance]). It over-builds on purpose: "Effort has no ceiling. Over-build", plus the likely next asks behind seams ([SKILL.md][skill-founder]). A normal run "takes hours", and the README says it is "Not for small things" ([README][readme-cost]).
- **Strongest part: `100x finish` refuses claims it can't back.** It refuses a hero screenshot that is blank, a screen run it didn't sign, an ask closed without evidence, an untriaged review finding, missing polish passes, and a stale or never-failed property ([finish.mjs][finish-asks], [pipeline][pipe-finish]). The authors say plainly that this checks shape, not truth: "An agent set on faking them still can, because the agents and the tool share a machine" ([pipeline][pipe-honest]).
- **Second strongest: mutation testing of checks.** `100x verify mutate` plants single-edit defects in temp copies of the project and counts how many a check catches ([verification][ver-mutate]). That is a direct measure of how strong a test is. lightsout's Sealed tests have no such measure today.
- **Review by a second model, started by the builder.** A judge from another vendor reviews in up to 5 rounds. The builder starts it, then accepts, rejects or defers each finding itself. The CLI only checks that each reason "points at something checkable", and any digit passes ([judge][judge-steps], [review.mjs][rev-checkable]).
- **"Formally verified, production-ready" is marketing.** Their own verification doc limits a pass to "the model and its bounds", and only an exhaustive search counts as more than sampling ([README][readme-levels], [verification][ver-system]). The skill itself says it builds prototypes ([SKILL.md][skill-stance]).
- **For lightsout:** borrow mutation scoring for Sealed tests, evidence classes on Assumptions, and the honest "what this proves / doesn't" framing. Don't adopt the suite as a Target plugin for ticket work. Its asking model, branches, tags, scope growth and hours-long runs clash with lightsout's Runs (section 5).

## 2. Dimensions

### Repo facts

| Item | Value |
|---|---|
| Description | "100x is a skill by a former Cursor engineer that turns prompts into formally verified, production-ready code" ([repo][repo], [README][readme-tagline]). The "former Cursor engineer" part is a vendor claim. I didn't verify it. |
| Licence | MIT ([LICENSE][license]). Built from Cursor's `pstack` plugin (MIT), pinned at `bf0c7cd` ([UPSTREAM.md][upstream]). |
| Stars, forks | 6,359 stars, 499 forks (`gh api`, 2026-12-12). |
| Created, pushed | 2026-11-23, 2026-12-12. So the star count built up in under three weeks. The README leads with "#1 Riser" and "Seismic Peak" badges ([README][readme-badges]). Read these as popularity signals, not as evidence of use. |
| Releases | 9: [v0.1.0][rel-010] (2026-11-25) to [v0.1.8][rel-018] (2026-12-09). The status badge says beta ([README][readme-status]). |
| Commits | 331 at the HEAD read. 303 are from the owner account, and five other people have 1 to 12 each (`gh api .../contributors`). The README calls it "built by one person" ([README][readme-sponsor]). |
| Shape | Skills in `skills/` and a Claude Code plugin copy in `plugins/100x/`, a Node 22 CLI in `lib/`, and a test suite in `test/` ([plugin.json][plugin-100x], [root plugin.json][plugin-root]). |
| Field use | Per the README's harness list, only Cursor and Claude Code "have had full 100x runs by the author" ([harnesses][harness-run]). The overnight mode says a real night of several children is "Unproven" ([overnight][night-proven]). |

### Task intake

- **One brief in a chat.** The input is the message after `/100x`. Only four "number phrases" change a run (`3 versions`, `for 10 hours`, `5 rounds of judging`, `max 5 subagents`). Other words do nothing ([SKILL.md][skill-phrases]). There is no issue, file or tracker intake.
- **Fit check (prompted).** Before creating anything, the agent sorts the job into one of three kinds. A new project is built from scratch. A big change to an existing repo works on branch `100x/<slug>`. A small edit gets "Make it, run the project's own check once, commit, reply in three lines. Stop." ([SKILL.md][skill-fit]). A ticket-sized lightsout Task would often land in the small-edit branch, which skips the whole pipeline.
- **The brief is expanded into a long prompt.** The agent writes `.100x/project.md` with Goal, Rules, Riskiest unknown, Asks, Scope, Test material, Do not, Assumptions, Properties, Must not break, Moment and Judge focus ([prompt.md][prompt-sections]). `100x prompt check` enforces structure only: every section written, at least three rules, three asks, two judge-focus lines and a question mark in the riskiest unknown. The doc admits "It cannot tell a good prompt from a thin one" ([prompt.md][prompt-check], [prompt.md][prompt-done]).
- **Owner's rules first (prompted).** The agent reads global and local `CLAUDE.md`, `AGENTS.md` and `.cursor/rules` before writing the prompt. A rule that forbids what the run needs gets one question when the owner is present. When the owner is away, it gets the stricter reading and a logged row ([SKILL.md][skill-rules], [rules.md][rules-away]).

### Asking or assuming

- **Two modes, keyed to whether the owner is "here".** Present: "ask one short question and build nothing until they answer" when the message isn't a brief, has two readings that build different things, or clashes with the owner's rules ([SKILL.md][skill-unsure]). Away: "never ask: take the most reasonable reading and log it" ([SKILL.md][skill-unsure-away], [unattended.md][unatt-decide]). "Away" means the `100x-overnight` skill or a fill clock ([SKILL.md][skill-stance]). No other signal sets it.
- **No risk split.** Taste forks are never asked about: the agent builds both behind a switch ([SKILL.md][skill-options]). When away, every ambiguity becomes the "cheapest reversible choice", logged as `guess` ([unattended.md][unatt-decide]). A requirement that truly needs the owner (a paid API with no key) is dropped and named on the first line of the final message. "A stopped run helps nobody" ([unattended.md][unatt-block]). lightsout's `notify` channel blocks a high-risk question instead of guessing. 100x has no equivalent.
- **Assumptions are recorded, with an evidence class.** `.100x/decisions.tsv` is append-only, with columns `ts phase decision why evidence result`. Evidence starts with `measured.`, `inferred.` or `guess.` ([decisions.md][dec-cols]). The CLI writes the row and stores missing evidence as `guess, no evidence yet` ([decisions.md][dec-cmd]). Whether the agent writes a row at each real decision is prompted.
- **A pre-build brief-shaping mode.** `100x-adhd` asks one question at a time, at most four, then says "Assuming <x>" for the rest. "Nothing builds before that word [go]" ([adhd][adhd-steps]). It is interactive and chat-only.

### Planning

- **The prompt is the plan, and no one approves it.** "Decide and log inside the prompt, never ask" ([SKILL.md][skill-open]). The pre-flight (at most 12 lines: goal, asks, moment, riskiest unknown, the must-not-break check, at most three assumptions) is sent as a statement, and the agent "keep[s] working" ([SKILL.md][skill-preflight]). This matches lightsout's default with the Plan gate off ([ADR 0011](../adr/0011-plan-gate-opt-in.md)). There is no Plan gate equivalent except `100x-adhd`'s "go".
- **Riskiest part first.** Stage 1 builds the riskiest slice and gives it a verdict with evidence. A needs-work verdict pivots the idea at most twice ([pipeline][pipe-table]).
- **Proof asks.** The prompt guide asks for a proof per claim the stages can't see. Its shapes are a planted case, a clean control, real input, an honest limit and a blind A/B ([prompt.md][prompt-proof]). This is prompted, but it is a good checklist for anyone writing acceptance tests.

### Verification and tests

- **Six properties per block.** For logic code the agent writes state, transitions, preconditions, postconditions, invariants and liveness. It then models them for a bundled explicit-state checker that calls the project's real functions ([verification][ver-six], [verification][ver-checker]). Before touching logic code it runs `100x verify cover`. `NO RULE` starts this procedure ([SKILL.md][skill-norule]). Whether the agent runs `cover` is prompted. What the ledger holds at finish is enforced (next bullet).
- **The ledger (enforced at finish).** `verify/ledger.tsv` is tracked in git. Each row stores a hash of the code it covers, so a change makes it `stale`. A row with no failing run on file is `unproven` ([verification][ver-ledger], [verify.mjs][verify-states]). `100x finish` refuses an empty, stale, broken or never-failed ledger ([verification][ver-norule], [finish.mjs][finish-ledger]). But a failing run "typed by hand is accepted". It only gets a warning, "which nothing can tell from a real one" ([verify.mjs][verify-byhand], [verification][ver-byhand]).
- **Mutation scoring (enforced as a measure, not a gate).** `100x verify mutate` copies the project to temp folders, plants one edit per copy (flipped comparison, `&&`↔`||`, off-by-one, dropped `throw` and so on), runs the check, and reports killed, survived and invalid ([verification][ver-mutate], [verification][ver-edits]). The copy holds only files git lists. A check that reads an ignored file "is red in the copy and green in the project", and the tool names those files ([verification][ver-copy]). That is the same trap as lightsout #72 ([ADR 0015](../adr/0015-final-check-in-a-fresh-checkout.md)). The exit code stays 0 unless `--min` is passed, "because only a reader can tell a gap from an equivalent edit" ([verification][ver-exit]).
- **Measured on themselves, with caveats they state.** Their shipped example went from 77 of 95 planted defects caught to 95 of 95. They warn that the author knew the 18 survivors first, so the second score "says nothing about the holes nobody has found" ([verification][ver-score]). A third-party test by "Plain Reckoner" (85 of 92 caught) is quoted in their doc ([verification][ver-reckoner]). I didn't read that report, so treat the number as a relayed claim.
- **One "must not break" check per app.** One or two checks of the thing that would ruin the work, such as money maths or screen sizes ([must-not-break.mjs][mnb-max], [pipeline][pipe-table]). Showing it fail first is prompted: plant a defect in a throwaway `git archive` copy and watch it fail ([must-not-break.md][mnb-red]). The CLI checks only that the output file exists, has numbers in the summary and has no `FAIL` line when the status is pass ([must-not-break.mjs][mnb-check]). The agent writes that file itself. Only the `screen-sizes` kind rests on a run the tool signed.
- **Turning it off.** `no verification` in the brief, a config flag, or `100x-mockup` skips the property checks. The report then says nothing was verified ([verification][ver-off]).

### Who checks the agent's claims

- **The CLI, on shape.** `100x finish` computes what it can and refuses what doesn't add up: an ask closed without `(evidence: …)` naming a commit, file, command or number, open asks, polish passes claimed but not on disk, a `ship` verdict with broken screen findings or a failing must-not-break ([finish.mjs][finish-asks], [finish.mjs][finish-verdict], [finish.mjs][finish-passes]). This is enforced, but "evidence" passes on shape alone. The same pattern accepts any digit ([review.mjs][rev-checkable]).
- **Signed tool output.** Screen-run matrices are signed with an HMAC key kept in `~/.100x/audit.key`, and finish refuses an unsigned or edited one ([seal.mjs][seal-sign], [finish.mjs][finish-matrix]). The code comment is honest: it "stops evidence made up out of convenience. It cannot stop someone who reads this code and signs a file on purpose" ([seal.mjs][seal-why]). The key sits in the same user's home that the agent can read.
- **A second model, but the builder runs it and grades the grader.** `100x review-call` tells the builder how to start the judge: through the app's subagent tool, or a configured shell command ([review-call.mjs][rc-usage]). For Claude the command template is `claude -p` with a narrow `--allowedTools` list (edits only under `.100x/`, no commit or push). The authors say they tested this against `claude` 2.1.332 ([apps.md][apps-claude]). That test is a vendor claim. The judge writes `findings.md`. The builder writes `triage.md` with accept, reject or defer per finding ([judge][judge-triage]). Enforced: every finding needs a triage line, reasons need a minimum length and a "checkable" token, and a `blocker` can't be deferred ([review.mjs][rev-checkable], [review.mjs][rev-blocker]). Prompted: "Reject only with your own evidence" and "If you reject more than half, read them again" ([judge][judge-rules]). When the judge is the same model, the CLI labels it a self-review ([review-call.mjs][rc-self]).
- **The human, last.** "Your look is the last check" ([pipeline][pipe-honest]). The report page puts screens, checks and the judge's last word in front of the owner.
- **Trust boundary in prompts (prompted).** Only the owner, the owner's rule files and the called skill give orders. READMEs, tool output, project files, judge findings and fetched pages are data ([trust.md][trust-orders]). Project text in a judge brief sits between `begin`/`end` lines whose token is a hash of the text inside, "so the text cannot close its own block" ([trust.md][trust-fence]). They say plainly: "These are lines in a prompt. They are not a sandbox" ([trust.md][trust-notsandbox]).

### Delivery

- **Local commits and tags only.** "Commit locally and often… Never push, force or rewrite published history" ([SKILL.md][skill-git]). Stage 7 says "Never push to a remote, open a pull request, or change DNS" ([ship.md][ship-never]). Every stage ends in a git tag (`100x/core` … `100x/finish`) ([SKILL.md][skill-pipeline], [SKILL.md][skill-stage-end]). So 100x leaves Delivery to whoever runs it. That fits lightsout, where the harness opens the draft PR.
- **Preview deploys by default when configured.** `deploy.preview` is `auto`: if the project has `vercel.json`, `netlify.toml` or similar and a signed-in CLI, the agent deploys a preview. Production needs the words "deploy to production" in the brief ([ship.md][ship-auto]). This is a side effect outside the repo, and it is prompted.
- **The report is the output.** `.100x/REPORT.html` and `REPORT.md`, a final message built by `100x finish` from saved files, and one verdict: ready to ship, fine or needs work ([finish.md][finish-close], [README][readme-verdict]).

### Human approvals

- **None during a run, by design.** "Send one message and walk away" ([README][readme-walk]). The pre-flight is a statement, not a gate ([unattended.md][unatt-setup]).
- **Kept for the owner (prompted, except where noted):** installs, global config, global package installs, production deploys and Cursor logins. "An unattended run starts none of the rows that need the owner's click or say-so" ([trust.md][trust-ops], [trust.md][trust-unatt]). The trust table says what holds each rule. Most are "text". A few are code: `review.command` can only be set with `--global` and is never read from a project file, and the watchdog refuses to arm without an end time ([trust.md][trust-ops]).
- **Watchdog.** For long runs, the skill asks the agent to create a scheduled task in the owner's app that nudges the thread every few minutes. It is "a standing change to the owner's machine", so the CLI refuses it without an owner-set end time ([watchdog.md][wd-what]). This keeps a chat alive. lightsout doesn't need it, because its Runs are processes it starts and ends.

### Enforced or only prompted

| Behaviour | Enforced or prompted |
|---|---|
| Prompt sections present, minimum counts | Enforced by `100x prompt check` and finish, on structure only ([prompt.md][prompt-check]) |
| Ask the owner when present, never when away | Prompted ([SKILL.md][skill-unsure]) |
| Decision rows with `measured`/`inferred`/`guess` | Row format enforced by `100x log`. Writing a row is prompted ([decisions.md][dec-cmd]) |
| Run `verify cover` before logic changes | Prompted ([SKILL.md][skill-norule]) |
| Ledger non-empty, fresh, each row seen failing | Enforced at finish. A hand-typed red run is accepted with a warning ([verify.mjs][verify-byhand]) |
| Must-not-break shown failing first | Prompted. Only file presence, numbers and no `FAIL` line are checked ([must-not-break.mjs][mnb-check]) |
| Screen-run results | Enforced: signed by the tool, refused if edited or older than the run ([finish.mjs][finish-matrix]) |
| Every ask closed with evidence | Enforced, by regex shape ([finish.mjs][finish-asks]) |
| Every review finding triaged, blockers not deferred | Enforced ([review.mjs][rev-blocker]) |
| Judge is a different model | Prompted. The CLI labels a same-model judge as a self-review ([review-call.mjs][rc-self]) |
| Judge can't edit code | Enforced only by the `claude -p --allowedTools` template, if the owner uses it ([apps.md][apps-claude]) |
| Never push, never open a PR | Prompted ([ship.md][ship-never]) |
| Data is not orders | Prompted, with hash-fenced blocks in judge prompts ([trust.md][trust-fence]) |

## 3. What lightsout could take, ranked

1. **A mutation score for Sealed tests.** After the build, plant single-edit defects in the changed code, in fresh copies of the tracked files, and count how many the Sealed tests catch. A low score means the tests are weak, even if they failed on the base and pass now ([verification][ver-mutate], [verification][ver-edits]). Start as a number in the PR body, not a Gate verdict. Their reason holds: only a reader can tell a real gap from an equivalent edit ([verification][ver-exit]). Medium. Their copy-only-tracked-files rule backs up ADR 0015.
2. **An evidence class on each Assumption.** Tag each recorded Assumption `measured`, `inferred` or `guess`, with what it rests on ([decisions.md][dec-cols]). A reviewer can scan the guesses first. Small.
3. **State what each check proves and what it doesn't.** 100x splits results into exhaustive, bounded and sampled, and lists "What it cannot show" next to every tool ([README][readme-levels], [verification][ver-cannot]). The Delivery PR body could say the same for each Gate layer: sealed tests on what, the private check on what, and what neither covered. The standalone `prove-it` skill is a short version of this habit ([prove-it][proveit-rule]). Small.
4. **Proof-ask shapes for the Sealed-test writer.** Planted case, clean control, real input, honest limit ([prompt.md][prompt-proof]). Add them to the Sealed-test prompt as a checklist. Small and prompted, which is fine there, because the Gate runs the tests.
5. **Triage rules for any review step lightsout adds.** Every finding gets accept, reject or defer with a reason. A blocker can't be deferred. A finding with no severity counts as a blocker ([review.mjs][rev-blocker], [judge][judge-rules]). If lightsout ever adds an agent reviewer, keep these rules but have lightsout, not the builder, decide whether a rejection holds. Small.
6. **Hash-fenced untrusted text in prompts.** Wrap ticket comments and repo text in begin/end lines keyed to a hash of the content, so the text can't close its own block ([trust.md][trust-fence]). Cheap hardening for the Intent check and Sealed-test prompts. It isn't a sandbox, and they say so. Small.

## 4. What lightsout should not take

- **Over-building.** "Founder effort", "Options by default" and the Depth stage that builds predicted next asks ([SKILL.md][skill-founder], [pipeline][pipe-table]). In a ticket-sized Task this is scope creep in the PR.
- **Guessing on every ambiguity when away.** 100x turns every open point into a logged guess and drops blocked asks ([unattended.md][unatt-decide], [unattended.md][unatt-block]). lightsout's Intent check and risk-based Ask channel exist so that a high-risk point blocks instead.
- **Agent-written evidence checked by shape.** Must-not-break output files, hand-typed red runs, and "checkable" reasons that pass on any digit ([must-not-break.mjs][mnb-check], [verify.mjs][verify-byhand], [review.mjs][rev-checkable]). The GLOSSARY rule stands: the agent saying "tests pass" never counts. 100x's own docs agree that a same-machine agent can fake these ([pipeline][pipe-honest]).
- **The builder launching and triaging its own judge** ([judge][judge-steps]). In lightsout, checks run outside the agent's reach ([ADR 0006](../adr/0006-gate-sealed-tests-then-private-check.md)).
- **Signing with a key the agent can read** ([seal.mjs][seal-why]). lightsout gets the same effect more cheaply. Its Gate produces its own results and never reads the agent's.
- **Hours-long runs, five review rounds and three polish passes** ([README][readme-cost], [SKILL.md][skill-pipeline]). That cost doesn't fit ticket work.
- **Auto preview deploys** ([ship.md][ship-auto]). That is an outside side effect a Task didn't ask for.

## 5. As a Target-side plugin (ADR 0013)

[ADR 0013](../adr/0013-targets-opt-in-to-plugins.md) lets a Target list Claude Code plugin folders, each passed as `--plugin-dir`, while lightsout ships no skills. 100x can load that way: `plugins/100x/.claude-plugin/plugin.json` and the root `.claude-plugin/plugin.json` are both valid plugin manifests ([plugin-100x], [plugin-root]). It would still be a poor fit for lightsout Tasks:

- **It needs a host install the agent may not do.** The skills need the `100x` CLI on PATH, installed by the owner from a pinned release. The agent "installs nothing" ([SKILL.md][skill-compat], [SKILL.md][skill-init]). The CLI keeps global state in `~/.100x`: config, the signing key and a registry of runs ([design.md][design-files], [seal.mjs][seal-sign]). A Target config alone can't bring that in.
- **It asks and stops in a headless Run.** Unless a fill clock or overnight mode is set, the owner counts as "here". Then an unclear brief gets a question and "nothing built until they reply" ([SKILL.md][skill-unsure]). Under `claude -p` that ends the Run with a question that lightsout's Ask channel never sees. This is my inference from the skill text, not tested.
- **It fights the worktree.** A big change goes on a new branch `100x/<slug>` ([SKILL.md][skill-fit]), but lightsout's worktree already has its branch. Each stage writes a `100x/<stage>` tag ([SKILL.md][skill-stage-end]). Git tags are shared by all worktrees of a repo, so two Runs on one Target would collide on them. That is my inference from how git works, not something the repo discusses.
- **It writes its own files into the Delivery.** `.100x/` is gitignored by `100x init`, but `verify/ledger.tsv`, `verify/history.tsv`, `verify/red/` and `verify/mutation/` are tracked on purpose ([SKILL.md][skill-init], [verification][ver-ledger]). Every Delivery would carry them into the Target. ADR 0013 accepts this only when the Target owner chose the plugin, and it should be a choice they make knowingly.
- **Small Tasks skip it anyway.** A small edit gets "Make it, run the project's own check once, commit… Stop" ([SKILL.md][skill-fit]). For many tickets the plugin would add a prompt and little else.

**Verdict.** Don't recommend the full suite for lightsout Targets. A Target owner who builds prototypes overnight could opt in, knowing the points above. The standalone `prove-it` skill is the one piece that fits ticket work: one `SKILL.md`, no CLI, prompted only ([prove-it][proveit-rule]). It isn't in a plugin folder, though. It would reach a Run through the repo channel (`.claude/skills/` in the Target) or a personal plugin that wraps it. Its value under lightsout is small, because the Gate already ignores the agent's "done". It would mostly make PR bodies more honest.

## 6. Leads

- The Plain Reckoner outside test (85 of 92 planted defects caught) ([verification][ver-reckoner]). I didn't read it. It's the only outside measure of the checker.
- `100x-bakeoff`, a blind A/B of the same agent with and without the skill. The README leaves the benchmark headline as an empty placeholder ([README][readme-bench]). No published result was found at this commit.
- `lib/mutate.mjs` (45 KB) has the edit operators and the timeout rules. Worth a read if lightsout builds item 1 of section 3.
- `pstack` in `cursor/plugins`, the upstream that 100x reworked ([UPSTREAM.md][upstream]). It keeps the "pull request endings" and delegated implementation that 100x dropped ([UPSTREAM.md][upstream-out]), so it may be closer to lightsout's shape.

[head]: https://github.com/DeadInternetStudios/100x-engineer-skill/commit/43be298972a2eb015afd6383a68b1c179d36636b
[repo]: https://github.com/DeadInternetStudios/100x-engineer-skill
[rel-010]: https://github.com/DeadInternetStudios/100x-engineer-skill/releases/tag/v0.1.0
[rel-018]: https://github.com/DeadInternetStudios/100x-engineer-skill/releases/tag/v0.1.8
[license]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/LICENSE
[upstream]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/UPSTREAM.md#L1-L5
[upstream-out]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/UPSTREAM.md#L23-L25
[plugin-100x]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/plugins/100x/.claude-plugin/plugin.json#L1-L23
[plugin-root]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/.claude-plugin/plugin.json#L1-L14
[readme-badges]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/README.md#L10-L17
[readme-status]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/README.md#L21-L25
[readme-tagline]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/README.md#L35
[readme-bench]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/README.md#L57
[readme-levels]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/README.md#L102-L108
[readme-walk]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/README.md#L178-L180
[readme-steps]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/README.md#L197-L213
[readme-verdict]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/README.md#L232
[readme-cost]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/README.md#L309-L316
[readme-sponsor]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/README.md#L463-L465
[skill-compat]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L5
[skill-stance]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L14-L21
[skill-founder]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L23
[skill-options]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L24
[skill-phrases]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L55-L65
[skill-unsure]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L67-L73
[skill-unsure-away]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L75
[skill-rules]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L77-L79
[skill-fit]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L89-L92
[skill-init]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L93
[skill-open]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L95
[skill-preflight]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L98
[skill-pipeline]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L102-L117
[skill-stage-end]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L119
[skill-git]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L123
[skill-norule]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/SKILL.md#L129
[unatt-setup]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/unattended.md#L7-L12
[unatt-decide]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/unattended.md#L14-L22
[unatt-block]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/unattended.md#L31-L33
[rules-away]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/rules.md#L21
[dec-cols]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/decisions.md#L3-L12
[dec-cmd]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/decisions.md#L14
[adhd-steps]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x-adhd/SKILL.md#L33-L34
[prompt-done]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/prompt.md#L7
[prompt-sections]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/prompt.md#L24-L36
[prompt-check]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/prompt.md#L38
[prompt-proof]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/prompt.md#L40-L52
[pipe-table]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/pipeline.md#L40-L49
[pipe-finish]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/pipeline.md#L50
[pipe-honest]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/pipeline.md#L52-L56
[design-files]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/design.md#L51-L66
[harness-run]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/harnesses.md#L138
[ver-six]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L9-L22
[ver-checker]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L24-L38
[ver-reckoner]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L56
[ver-score]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L64-L71
[ver-mutate]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L88-L99
[ver-copy]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L101
[ver-edits]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L103-L113
[ver-exit]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L115
[ver-cannot]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L135-L142
[ver-system]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L144-L152
[ver-ledger]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L154-L166
[ver-byhand]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L180-L182
[ver-norule]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L184-L186
[ver-off]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/docs/verification.md#L188-L190
[verify-states]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/verify.mjs#L119-L129
[verify-byhand]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/verify.mjs#L298-L299
[finish-matrix]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/finish.mjs#L52-L61
[finish-passes]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/finish.mjs#L174
[finish-ledger]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/finish.mjs#L265
[finish-asks]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/finish.mjs#L269-L278
[finish-verdict]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/finish.mjs#L282
[seal-why]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/seal.mjs#L7-L9
[seal-sign]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/seal.mjs#L37-L44
[mnb-max]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/must-not-break.mjs#L4-L5
[mnb-check]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/must-not-break.mjs#L41-L61
[mnb-red]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/must-not-break.md#L41
[rev-checkable]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/review.mjs#L93-L103
[rev-blocker]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/review.mjs#L141-L146
[rc-self]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/commands/review-call.mjs#L7-L8
[rc-usage]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/lib/commands/review-call.mjs#L34-L51
[apps-claude]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/apps.md#L68-L76
[judge-steps]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x-judge/SKILL.md#L26-L46
[judge-triage]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x-judge/SKILL.md#L39-L44
[judge-rules]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x-judge/SKILL.md#L48-L55
[trust-orders]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/trust.md#L7-L26
[trust-fence]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/trust.md#L37-L41
[trust-notsandbox]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/trust.md#L43
[trust-ops]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/trust.md#L45-L63
[trust-unatt]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/trust.md#L67
[ship-auto]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/ship.md#L3-L7
[ship-never]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/ship.md#L20-L22
[finish-close]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/finish.md#L56-L64
[wd-what]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x/references/watchdog.md#L5-L14
[night-proven]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/skills/100x-overnight/SKILL.md#L46-L49
[proveit-rule]: https://github.com/DeadInternetStudios/100x-engineer-skill/blob/43be298972a2eb015afd6383a68b1c179d36636b/standalone/prove-it/SKILL.md#L20-L37
