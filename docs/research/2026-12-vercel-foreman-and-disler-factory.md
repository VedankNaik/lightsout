# Vercel's Foreman (eve) and disler's super-simple-software-factory

Read on 2026-12-05 with `gh api`, from code and docs, not only READMEs. Nothing was cloned, installed or run. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md). Every link is pinned to the commit read:

- Foreman: `vercel-labs/eve-software-factory-template` at `2e26691` (2026-11-25).
- eve (the framework Foreman runs on): `vercel/eve` at `8fae94f` (2026-12-05).
- SSSF: `disler/super-simple-software-factory` at `de31374` (2026-08-02).

## 1. Summary

- **Foreman** is a Vercel Labs template for the **eve** agent framework. A ticket from GitHub, Linear or HTTP goes through decision-model triage, then analyst, implementer and reviewer stations. Each station runs in its own Vercel Sandbox. The run ends in a draft PR that a person marks ready.
- Foreman's pause is real and durable on attended runs. eve parks the turn, holds no compute, survives restarts and resumes on a trusted reply comment. Unattended runs never wait: they post questions and stop. A re-label resumes the same thread-bound session. Neither path has a timeout.
- Foreman's strongest part is the trust boundary. Trust is stamped at dispatch. One policy module maps each caller class to run, wait or deny. GitHub tokens are leased per command and never enter a sandbox, and egress goes to an allowlist.
- **SSSF** is a single-commit Claude Code skill. It stamps Python "ADW" workflows into a repo, and code owns the loop. Its two ideas for us are tests run as a code phase, not by the agent, and a `writes` allowlist with a protected grader, enforced by diffing the tree after each agent call and rolling back.
- Neither has a plan gate, a human-wait timeout or an Assumption log as such. Foreman comes closest on the log: its analyst schema has `assumptions` and `open_questions` fields. SSSF has no sandbox, no branch, no PR and no human in the loop, and says so.

## 2. Foreman (vercel-labs/eve-software-factory-template)

### What "eve" is

- eve is Vercel's open-source agent framework: "The Open Framework for Building Agents", Apache-2.0, about 6.2k stars, created 2026-06-16, owned by the `vercel` org ([repo][e-repo], [docs][e-intro]).
- Foreman's own docs call it "the [eve](https://eve.dev) agent framework" and list it in the glossary ([ARCHITECTURE L14][f-arch-14], [glossary L261+][f-arch-gl]).
- Every eve session runs as one durable workflow on the open-source Workflow SDK, which becomes Vercel Workflow when deployed on Vercel ([execution model L16][e-exec-16]).
- Foreman pins `eve` 1.2.0 ([package.json][f-pkg]). It deploys on Vercel and uses Vercel Connect, Sandbox, Blob and AI Gateway ([ARCHITECTURE L169-178][f-arch-ext]).

### Intake

- **Label `factory` on an issue.** This runs unattended. The hook dispatches only on the `labeled` action, and only after checking that the labeler holds triage, write, maintain or admin on the repo. A failed lookup fails closed ([hooks.ts L74, L89-108, L222-244][f-hooks-issue]).
- **@mention.** This runs attended, and only for OWNER, MEMBER or COLLABORATOR commenters ([hooks.ts L199-214][f-hooks-comment]).
- **Linear Agent Session.** Attended. Every session is stamped trusted, because workspace membership is the gate ([linear.ts L5-32][f-linear]).
- **HTTP `POST /intake/v1/tickets`.** Unattended. Callers authenticate with a Vercel OIDC token or a shared secret of at least 32 characters. The schema is strict and the body is capped at 64 KiB. A ticket is idempotent on `externalId` ([intake.ts L161-226][f-intake-post], [ticket.ts L45-57, L94-102][f-ticket]).
- **Red CI on a `factory/*` PR.** This starts an unattended fix run ([hooks.ts L168-191][f-hooks-ci]).
- **A PR opened by anyone else** gets a summary-only run: it may read the PR and comment once ([hooks.ts L259-271][f-hooks-pr]).

### Stations and Task states

- **Triage first.** One decision-model call returns type, priority, complexity, labels from the repo's own set, likely duplicates and a lane: `pipeline`, `clarify`, `answer` or `duplicate` ([decisions.ts L274-287][f-lane]). Thresholds are set in code, for example clarification at 0.6 and duplicate at 0.85 ([decisions.ts L115-121][f-thresh]).
- On labeled issues and tickets, triage runs before the orchestrator's first turn, with a 60-second limit. If it fails, the orchestrator calls the tool itself ([pretriage.ts L36][f-pretriage-to], [ARCHITECTURE L215][f-arch-sec]).
- **Pipeline:** optional researcher, then analyst, implementer and reviewer, "strictly in order" ([instructions.ts L81-89][f-instr-pipe]).
  - Each station is a subagent with `tool: false`. The orchestrator calls it through a `run_<id>` workflow tool with a JSON output schema ([run_implementer.ts L28-35][f-run-impl], [schemas.ts][f-schemas]).
  - A station that fails, is cancelled or returns no data throws a tool error ([result.ts L32-50][f-result]). The orchestrator retries it once ([instructions.ts L88][f-instr-pipe]).
- **Review loop:** `request_changes` goes back to the implementer at most twice. If the work still fails, the run reports and opens no PR ([instructions.ts L99-101][f-instr-review]).
- **Task states: no state machine and no database.** "There is no application database" ([ARCHITECTURE L167][f-arch-167]).
  - The only explicit status set is the HTTP ticket's: `queued`, `running`, `awaiting-input`, `completed`, `failed` and `cancelled`. It is derived on each GET by folding the eve session's event log ([intake.ts L247-265][f-intake-status]).
  - On GitHub, the state is the issue thread plus labels.

### Asking, pausing, resuming, approvals

- **Policy.** `approval.ts` returns one of three outcomes: `not-applicable` (run), `user-approval` (stop and wait for a person) or `denied` ([approval.ts L20-42][f-appr-head]).
  - Unattended runs are denied, never parked, "because an unattended turn has nobody to answer an approval card and would park forever" ([trust.ts L3-17][f-trust-auto]).
  - The ship gate covers `pr ready` and a non-draft `pr create`. It always waits for a person, even when the caller is trusted, and is denied when unattended ([approval.ts L106-118][f-ship]).
- **Attended mechanism (eve).**
  - A pause comes from a tool approval or a `ctx.ask()` question. eve emits `interaction.opened`, and the turn parks as `turn.paused` ([eve pause-and-resume L3-8][e-pause]).
  - "The wait survives process restarts, so it can last seconds or days. When the answer arrives, the run continues where it stopped" ([eve HITL L11][e-hitl]). A parked turn "holds no compute until the input arrives" ([execution model L99][e-exec-99]).
  - The state kept is the session's workflow checkpoint and event log. Nothing Foreman-specific is stored.
  - On GitHub the request is posted as a comment, and a reply comment answers it ([eve GitHub L161][e-gh-161]). Foreman routes replies through the mention gate, so "an untrusted account's 'approve' never reaches the waiting session" ([ARCHITECTURE L209][f-arch-209], [github.ts L77-83][f-gh-hitl]).
- **Unattended clarify.**
  - The injected task says: "post the questions as a comment on the issue and stop; someone will re-label the issue when they've answered" ([hooks.ts L115-120][f-intake-task]).
  - eve binds one session to one thread: "Each later comment in that thread … continues the same session" ([eve GitHub L63][e-gh-63]).
  - Foreman's pre-triage code expects the re-label as "a later turn in the same session (an issue labeled again after its questions were answered)", which is triaged afresh ([instructions/pretriage.ts L12-17][f-pretriage-dyn]). So the resume keeps the conversation.
  - Undocumented: no label such as `needs-human` marks the parked state. Also undocumented: whether a re-label has to remove the label first. GitHub only fires `labeled` when a label is added.
- **HTTP tickets.** "A ticket is one run." The answers come back as a new ticket with a new `externalId`, which means a new session with no shared history ([README L117][f-readme-117], [intake.ts L83-88][f-intake-task2]).
- **Stations cannot ask.** "Nothing inside a station may need [approval]", and this is a project convention, not a framework guarantee ([ARCHITECTURE L206][f-arch-206]). The implementer is told: "You cannot ask questions mid-run … make the narrowest reasonable choice and record it in `deviations`" ([implementer instructions L32][f-impl-32]).
- **Classifier bias.** It is told to "Be decisive … note assumptions in the summary rather than blocking" ([classifier instructions L15][f-class-15]).

### Timeouts

- **Human waits: none.** In eve, "A session never expires while a turn is open, such as while … it waits for a person to answer" ([eve runtime limits L95-101][e-limits]).
- **Idle sessions** end after `sessionTimeoutMs`, 30 days by default. Foreman does not set it ([agent.ts][f-agent]). After it ends, the next message at the address starts a fresh session ([eve runtime limits L103-107][e-limits]). An unattended issue that is re-labelled after 30 days therefore starts cold. This is my reading of the two sources together.
- **Commands:** `gh` 90 s, `git` 110 s, leased clone or checkout 10 min, signed push 110 s ([lease.ts L561-563][f-lease-to], [push-signed.ts L60][f-ps-60]). Pre-triage 60 s. Callbacks 10 s ([ARCHITECTURE L213][f-arch-sec]).

### Sandbox, isolation and egress

- The root sandbox and the analyst, implementer and reviewer sandboxes are separate Vercel Sandboxes. Each station clones the repo fresh per session ([repo-sandbox.ts L175-219][f-init], [reviewer sandbox.ts][f-rev-sbx]).
- **Egress allowlist.** By default each sandbox reaches GitHub's hosts and the public package registries, matched by exact hostname with no wildcards ([egress.ts L63-111, L162-165][f-egress]). `FACTORY_SANDBOX_EGRESS=open` removes the allowlist ([README L67][f-readme-67]).
  - The classifier and researcher run in eve's default sandbox, which the allowlist does not cover ([ARCHITECTURE L217][f-arch-217]).
  - The project says the allowlist "has not been exercised against a live sandbox" ([ARCHITECTURE L232][f-arch-232]).
- Install scripts are off by default. `FACTORY_SETUP_COMMAND` runs after the clone with no GitHub credential ([repo-sandbox.ts L143-174][f-init]).

### Trust boundaries

- "Trust is decided at dispatch, not in the prompt." It is stamped into session auth on the signed webhook and read only through `trust.ts` ([ARCHITECTURE L192][f-arch-192], [trust.ts L19-43][f-trust-stamp]).
- **Caller classes:**
  - Unattended runs (label, ticket, CI) may apply labels, comment on their own thread, close or reopen issues and open draft PRs, and nothing else. Their comments are scoped to the stamped thread number ([approval.ts L55-92][f-appr-write]).
  - Trusted callers run reversible writes without a prompt.
  - Anyone else waits for a person on writes.
- **The orchestrator has no shell.** It may run only whole `gh` commands, which the runtime parses against an allowlist and runs itself ([approval.ts L204-226][f-shell]).
- **Stations have a shell but only a read-only token.** Only the implementer may `git push`, and only to `factory/*`; `main` and `master` are always refused ([approval.ts L261-283][f-push], [ARCHITECTURE L204][f-arch-204]).
- **Untrusted text.**
  - The decision model only picks among the options it is given, so "the worst a hostile issue body earns is a wrong label".
  - Ticket fields are rendered as "unverified" claims. Issue titles are kept out of instructions ([ARCHITECTURE L214][f-arch-214], [ticket.ts L117-134][f-ticket-render], [decisions.ts L205-241][f-dec-q]).
- **Residual risk the project states.** A taken-over implementer can push to any branch the token allows, because the push runs in the same sandbox as its shell. That is why branch protection is required ([ARCHITECTURE L229][f-arch-229], [README L49][f-readme-49]).

### Caps and leases

- **Token budget per session window:** 100k output tokens or 40M uncached input tokens ([agent.ts L5-41][f-agent]).
  - On crossing it, eve asks on the channel whether to continue (a `budget` interaction).
  - "A session with nobody to ask fails its next model call instead" ([agent.ts L26-30][f-agent]).
- **Loop caps:** 2 review cycles, 1 station retry, 12 `gh` commands per call ([approval.ts L228-229][f-shell]).
  - 2 CI-fix attempts, counted from the fix-attempt comments on the PR. The comment is posted *before* the fix, so a run that dies still leaves its mark ([hooks.ts L122-147][f-hooks-ci-task]).
- **Do caps burn while waiting? No.** All caps count tokens or attempts, never wall-clock time. A parked turn uses neither (my reading of [agent.ts][f-agent] and [execution model L99][e-exec-99]).
- **Lease** here means a credential lease, not a task claim:
  - A token scoped to `FACTORY_REPO` is minted per command, in one of three scopes: `repo-read`, `repo-triage` or `repo-push` ([lease.ts L54-88][f-lease-scopes]).
  - The process holds a random placeholder. The sandbox firewall swaps in the real token only on requests carrying it ([lease.ts L478-534][f-lease-policy]).
  - There is no task claim lease. eve lets only one active session hold a channel address ([execution model L109][e-exec-109]).

### Verification independent of the agent

- **The reviewer** runs on a different vendor, in its own sandbox. It fetches the pushed branch, reads the real diff and re-runs "at least the fastest" checks. It judges each acceptance criterion with evidence ([reviewer agent.ts][f-rev-agent], [reviewer instructions L9-13][f-rev-instr], [schemas.ts L289-342][f-schemas-rev]).
  - The reviewer is still an agent. No harness code runs the tests before Delivery.
- **The implementer's `verification` field** is self-reported ([schemas.ts L260-275][f-schemas-impl]).
- **After Delivery,** the repo's own CI is the outside check. Red CI feeds the capped fix loop.
- Gate in our sense: **absent.** The draft PR plus a human marking it ready is the stop.

### Delivery

- **The implementer** pushes its branch, and the runtime performs the push. It reads the branch name from the command, sends it to the literal repo URL under a `repo-push` lease and refuses any URL rewrite (`rewriteGuard`) ([ARCHITECTURE L204-205][f-arch-204]).
- **The orchestrator** opens the PR with `gh pr create --draft`, and the runtime runs the command ([instructions.ts L103-110][f-instr-deliver]).
  - The model decides *when* to call it; the policy decides that it can only be a draft.
  - "Draft PRs are the unattended ceiling" ([ARCHITECTURE L200][f-arch-200]). Merge is not in the allowlist.
- **PR body:** problem, approach, acceptance criteria with the reviewer's pass or fail on each, verification, deviations and "Closes #N" ([instructions.ts L108][f-instr-deliver]). The analyst's `assumptions` are not named in that list.
- **Signed commits:** opt-in with `FACTORY_SIGNED_COMMITS=1`. Commits are replayed through the Git Data API so GitHub signs them, without forcing and without LFS ([push-signed.ts L6-38][f-ps-head]). This is "not exercised against GitHub" ([ARCHITECTURE L236][f-arch-236]).

### Memory

- **Factory brain:** one eve file-memory document per `FACTORY_REPO`, stored in private Blob, capped at 8,000 characters and recalled before every turn ([lib/memory/brain.ts L13-108][f-brain]).
  - Unattended runs get no write tools. They put a "Suggested factory brain note" in their final reply instead ([instructions.ts L112-116][f-instr-learn]).
  - Stations get recall only.
- **Per-user preferences** are scoped to the resolved principal, never to model input ([preferences.ts][f-prefs], [ARCHITECTURE L222][f-arch-222]).
- **Handoff artifacts** are passed by id through private Blob ([ARCHITECTURE L130][f-arch-130]).

### Models

- Orchestrator `anthropic/claude-opus-5.5-fast`; implementer `anthropic/claude-fable-5.2`; reviewer `openai/gpt-6.1-sol-fast`; analyst and classifier `openai/gpt-6.1-terra-fast`; researcher `anthropic/claude-opus-5.5`. Decision model `google/gemini-decision-1` ([models.ts L5-13][f-models]).
- The decision model is a discrepancy: ARCHITECTURE says it is `typesafe-ai/jev` ([ARCHITECTURE L177][f-arch-177]). The code is the source of truth.

### License, maturity, activity

- MIT. About 1.2k stars and 88 forks. 14 commits from 2026-08-12 to 2026-11-25, 3 contributors, 0 releases, 0 open issues (`gh api`, 2026-12-05). The maintainer is Vercel Labs (Ben Sabic) ([ARCHITECTURE L8][f-arch-8]).
- **Tests.** There is a large offline Vitest suite. The evals that need a live model are type-checked but not run in CI ([ARCHITECTURE L241][f-arch-241]).
- **Not exercised live, by the project's own admission:**
  - the egress allowlist;
  - token narrowing;
  - the fetch-only firewall rule;
  - signed push ([ARCHITECTURE L229-241][f-arch-229]).

## 3. super-simple-software-factory (disler)

### What it is

- It is a Claude Code skill, `.claude/skills/sssf/`. `install.py` stamps it into a target repo: `adws/adw_*.py` workflows, `adw_modules/`, prompts and a YAML roster ([README L120-139][d-readme-120]).
- "Deterministic Python owns the graph … Agent proposes, code disposes" ([README L3-4, L18][d-readme-18]).
- v1 runs only the `pi` coding agent ([README L365][d-readme-356]).

### Intake

- The command line only: `uv run adws/adw_*.py "<prompt or path/to/prompt.md>"`. A path is read as a file ([README L311][d-readme-311], [utils.py L55-63][d-utils-prompt]).
- There is no tracker, no webhook and no queue.

### Stations and Task states

- **Twelve starter chains.** The fullest is `adw_simple_sdlc`: plan, commit plan, build, a code test phase with up to 3 fix loops, review with up to 2 revise loops, a retest if code changed, commit build, diff, document and commit docs ([adw_simple_sdlc.py L5-14, L52-54][d-sdlc-head]).
- **Phase states:** `queued`, `running`, `success` and `fail`, defaulting to `fail` ("success must be earned") ([data_types.py L16-17][d-dt-status], [runner.py L72-111][d-runner-phase]).
- **Session status** in SQLite is `running` then success or fail ([tracer.py][d-tracer]).
- **Two-question finish:** `run.finish(accepted=…)`. Phases passing is not the same as the run being accepted, and one call sets the exit code, the db status and the banner together ([runner.py L114-142][d-runner-finish]).
- Seven SQLite tables trace every event live ([README L257-269][d-readme-257]).

### Asking, pausing, resuming, approvals

- None at run time. "No human-in-the-loop approval phase" ([README L390][d-readme-390]). The `engineer` lane only logs the request ([adw_simple_sdlc.py L78-80][d-sdlc-req]).
- The planner's purpose is a plan "the builder can implement without asking questions" ([planner system.md L5][d-planner]).
- **Before launch only:** the operating Claude Code agent should "Ask at most one question, only when two readings would produce different code. Otherwise state your assumption in the prompt and say so when you report" ([how_to_prompt_for_the_eng.md L91][d-howto]). The assumption lives in prose. Nothing records it.
- **Manual resume:** rerun with `--adw-id`. "each agent resumes its existing context window through `agent_map.json`" ([README L331][d-readme-331], [agents.py L228-232][d-agents-sid]). The state is on disk: the session dir, `agent_map.json`, the pi session files and SQLite.

### Timeouts

- **Coding agent: none.** `pi` is started with `Popen` and `process.wait()` with no timeout ([agent_pi.py L243-246, L281][d-pi]). "A coding agent hangs silently … The trace goes quiet rather than red"; you find the pid in `processes` and kill it ([README L359][d-readme-356]).
- **Quality commands:** 120 s default, 600 s for tests ([data_types.py L144][d-dt-timeout], [quality.py L140-146][d-quality-test]).
- A killed run finalises its trace to `fail` ([session.py L21-35][d-session-kill]).

### Sandbox, isolation and egress

- **None.** "There is no sandbox, no branch per run, no merge step" ([README L367, L390][d-readme-356]).
- The agent runs in the repo root with the operator's whole environment: "their PATH, toolchains and credentials are already live" ([utils.py L16-31][d-utils-env], [planner system.md L13][d-planner]).
- No egress control.

### Trust boundaries

- **Single operator.** Only someone with shell access can trigger it. There is no handling of untrusted ticket text.
- **Write boundary, enforced in code.** `writes:` per agent, plus `protected_files` (`adws/adw_modules/`, the config, `adws/adw_*.py`), so "no agent may edit the machinery that grades it" ([README L154-157, L179][d-readme-154]).
  - `permissions.snapshot()` fingerprints `git diff HEAD --numstat` plus untracked files before the call. `enforce()` compares afterwards, rolls back unauthorised changes and fails the phase ([permissions.py L50-68, L163-185][d-perm]).
  - The rule came from a real incident: a builder ran `git checkout adws/`, "discarding uncommitted changes to the very quality check it was about to be judged by" ([permissions.py L6-8][d-perm]).
- **Limits (my reading of the code):**
  - Gitignored paths never appear in the snapshot ([permissions.py L55-56][d-perm]).
  - An agent that runs `git commit` itself moves `HEAD`, so its changes may vanish from `git diff HEAD` and escape the check.
  - The agent is unsandboxed, so it can write outside the repo.

### Caps and leases

- **Bounded loops only:** 2 JSON-fix corrections, `retries` gate corrections per phase, 3 fix loops and 2 revise loops ([agents.py L24, L147-173][d-agents-gates], [adw_simple_sdlc.py L53-54][d-sdlc-head]).
- **No token or USD cap.** Usage is only recorded ([runner.py L65-69][d-runner-usage]).
- **No leases.** Process rows let you kill a run by `adw_id` ([README L259][d-readme-257]).

### Verification independent of the agent

- **Tests are code, not an agent.** `quality.run_tests()` runs as a `kind="code"` phase after the builder exits. Failures go back to the builder as an envelope ([adw_simple_sdlc.py L96-112][d-sdlc-test]).
  - Because of `protected_files`, the builder cannot change the grader without a rollback.
  - Weakness: tests run in the same working tree on the operator's machine.
  - Shipped placeholder commands exit 0: "Until you wire this, your test phase is theater" ([README L356, L383][d-readme-356], [quality.py L49-52][d-quality-ph]).
- **Gates check claims, not predictions.** Examples: `artifacts_exist`, `diff_matches_claims`, `tests_pass(cmd)`, and `verdict_consistent` (an approval with blocking items fails) ([gates.py L71-108][d-gates]).
  - A violation re-prompts the *same* session; nothing restarts ([README L243-245][d-readme-243]).
- A rejected review or red tests leave the code uncommitted ([adw_simple_sdlc.py L140-148][d-sdlc-verified]).

### Delivery

- **The harness commits, on the current branch.** The builder *proposes* `commit_message`, and a code phase runs `git add -A && git commit` ([README L215][d-readme-215], [git_helper.py L43-53][d-git]).
- `adw_simple_sdlc` makes three commits (plan, code, docs).
- No branch, no push, no PR, no signing.

### Memory

- None across tasks beyond the session dir and SQLite trace per `adw_id`. Agents hand work to each other through `context_handoff/` files and typed envelopes ([README L227][d-readme-243]).

### Models

- A per-agent `provider/model` roster. The starter uses `google/gemini-3.6-flash` (default, builder, scout), `fireworks/…/kimi-k3` (planner), and `openai/gpt-5.6-terra` and `openai/gpt-5.6-luna` (reviewer, documenter) ([README L93-97][d-readme-93]).

### License, maturity, activity

- MIT (IndyDevDan) ([LICENSE][d-license]). About 1.1k stars, 292 forks and 15 open issues. **One commit** (2026-08-02, "🚀"). 1 contributor and no releases (`gh api`, 2026-12-05).
- The author calls it "a starting point, not a product" ([README L375][d-readme-375]).

## 4. What each does that Sandcastle lacks

Sandcastle's baseline is in the [survey §3](2026-12-factory-tools-survey.md): sandbox providers, `resumeSession`, per-call caps, structured output on one-shot `run()` only, and no PR.

- **Foreman over Sandcastle:**
  - a durable, restart-safe pause with a trusted-reply path;
  - trust classes stamped at dispatch;
  - per-command credential leases with the token outside the sandbox;
  - an egress allowlist;
  - draft-PR delivery capped by policy;
  - decision-model triage;
  - an HTTP intake API with signed callbacks;
  - repo memory;
  - a separate-vendor reviewer in its own sandbox.
- **SSSF over Sandcastle:**
  - typed envelopes on every agent call, with in-session corrections (Sandcastle's `sandbox.run()` has no `output`);
  - a harness-run test phase;
  - a `writes` allowlist and protected grader, enforced with rollback;
  - a two-question `finish`;
  - a live SQLite trace.
- **Sandcastle over both:** local container and bwrap sandboxes that are not tied to one vendor. SSSF has none. Foreman needs Vercel Sandbox.

## 5. Mapping to our gaps

| Gap | Foreman | SSSF |
|---|---|---|
| `ticket` Ask channel (ask, pause durably, resume on reply) | **Fills it.** Attended runs park durably on an eve interaction and resume on a trusted reply comment ([e-hitl], [f-arch-209]). Unattended runs post questions, stop, and a re-label resumes the thread-bound session ([f-intake-task], [f-pretriage-dyn]). **Challenges** Sortie's shape: no `needs-human` label, and the trigger is a re-label, not a reply | Nothing at run time. Manual rerun with `--adw-id` resumes agent sessions ([d-readme-331]) |
| A Gate the agent cannot touch | **Absent.** Reviewer agent plus CI after PR plus a human. **Challenges** us: they rely on an independent reviewer and draft-only delivery instead | **Partly fills it.** Code-run test phase plus a protected grader with rollback ([d-sdlc-test], [d-perm]). Same tree and no sandbox, so weaker than a fresh-checkout Gate |
| Assumption log | **Partial.** Analyst `assumptions` and `open_questions`, implementer `deviations` ([f-schemas]). Deviations reach the PR body; assumptions are not required to ([f-instr-deliver]) | **None.** Assumptions stay in the launch prompt's prose ([d-howto]) |
| Harness-opened draft PRs | **Confirms it.** Draft is the ceiling, enforced by policy; the runtime runs `gh pr create --draft` ([f-ship], [f-arch-200]). The model still chooses when to call it | No PR. The harness commits ([d-git]) |
| Task states | **Partial.** The ticket API states `queued`, `running`, `awaiting-input`, `completed`, `failed` and `cancelled`, derived from the event log ([f-intake-status]). No state table | **Partial.** Phase and session status in SQLite ([d-dt-status]) |
| Plan gate before build | **Absent.** The plan goes straight to the implementer. Acceptance criteria become the reviewer's contract | **Absent.** The plan is committed before the build ("spec on record") but nobody approves it ([d-sdlc-head]) |
| Timeout policy | **Absent** for human waits ([e-limits]). A 30-day idle session timeout is the only expiry | **Absent.** No agent timeout either ([d-pi]) |
| Caps that don't burn while waiting | **Confirms it.** Token-window and attempt caps only, so a parked turn spends nothing ([f-agent], [e-exec-99]). CI attempts are counted from durable comments ([f-hooks-ci-task]) | Loop counts only. No token cap ([d-runner-usage]) |

## 6. Ideas worth borrowing, ranked

1. **Stamp trust at dispatch and put three outcomes in one policy module (Foreman).**
   - Unattended runs are *denied*, never parked, so nothing waits forever on an approval nobody will see ([f-appr-head], [f-trust-auto]).
   - It gives our `none` and `notify` channels a clean rule: in unattended mode a gated action is a denial plus a recorded Assumption, not a hang.
2. **Unattended clarify means post, stop, and resume on a human gesture in the same session (Foreman).**
   - Bind the session to the ticket thread so the resume keeps context ([e-gh-63], [f-pretriage-dyn]).
   - Add what Foreman lacks: a parked label and our timeout policy.
3. **Make the grader untouchable by diffing the tree, not by trusting tool lists (SSSF).**
   - Before and after each Run, compare the change-set, roll back writes outside `writes`, and protect the Gate's own files ([d-perm]).
   - Pair it with our fresh-checkout Gate so the gitignored-path and self-commit holes do not matter.
4. **Run tests as a code phase, and finish on two questions (SSSF).** Phases passed *and* the Gate accepted, set in one call so the trace, exit code and Task state cannot disagree ([d-runner-finish], [d-sdlc-verified]).
5. **Lease credentials per command and allowlist egress (Foreman).**
   - The token never enters the sandbox; a placeholder is swapped at the firewall.
   - Writes go only through commands the runtime parsed ([f-lease-policy], [f-egress]).
   - This is a medium-to-large build outside Vercel. The principle (no write token where the agent has a shell) is cheap to adopt.
6. **Make "draft" a policy ceiling, not a prompt instruction (Foreman).** Merge is not in the allowlist ([f-ship]).
7. **Triage with a decision model that picks only from closed options, with thresholds set in code (Foreman).** Keep stranger-written titles out of instructions ([f-lane], [f-dec-q]). This is a good shape for our Readiness check.
8. **Analyst `assumptions` and `open_questions`, plus reviewer `criteria_results` with evidence (Foreman).** Put them in the PR body. This is most of an Assumption log for little code ([f-schemas], [f-schemas-rev]).
9. **Count attempts from durable marks and write the mark before acting (Foreman's CI loop).** The count survives crashes and restarts ([f-hooks-ci-task]).
10. **Make intake idempotent on the caller plus an external id, bind status reads to the caller, and sign callbacks (Foreman).** Useful if we add an HTTP intake ([f-ticket], [f-intake-post]).
11. **Correct a bad output inside the same session, never by a cold restart (SSSF).** This answers Sandcastle's missing structured output on `sandbox.run()` ([d-agents-gates]).

**Not worth borrowing:**

- SSSF's inheritance of the operator's whole environment ([d-utils-env]).
- Foreman's dependence on Vercel Sandbox, Connect and Workflow, which can't be lifted out.
- Unbounded human waits (both).

## 7. Leads

- **eve's HITL and durability docs.** `ctx.ask()`, the `budget` interaction kind and `sessionTimeoutMs` are a ready model for park, resume and expiry ([e-pause], [e-limits]). eve also has a "Durable cross-channel notifications" pattern and a "multi-tenant approvals" pattern (`docs/patterns/` at `8fae94f`). Not read.
- **Workflow SDK** (workflow-sdk.dev), eve's durable engine. It may offer timers for a park timeout ([e-exec-16]). Not read.
- **Foreman's hosted docs** (`ask-foreman.dev/docs/pipeline`, `/memory`), linked from the README ([README L20][f-readme-18]). Not read.
- **SSSF's `example` branch** has real traces from planned and built runs ([README L398][d-readme-375]). Not read.
- **Open questions:**
  - Does a Foreman re-label need a remove first, in practice?
  - Do eve's GitHub channel addresses outlive the 30-day idle timeout?
  - Both need a live test.

<!-- Foreman, pinned to 2e26691237c1e14fcb714fa34ab1dcc0b8de88f6 -->
[f-pkg]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/package.json#L25-L29
[f-readme-18]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/README.md#L20
[f-readme-49]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/README.md#L49
[f-readme-67]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/README.md#L67
[f-readme-117]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/README.md#L115-L117
[f-arch-8]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L8-L10
[f-arch-14]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L14
[f-arch-gl]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L261-L263
[f-arch-130]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L130-L131
[f-arch-167]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L164-L167
[f-arch-ext]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L169-L178
[f-arch-177]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L177
[f-arch-192]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L192-L193
[f-arch-200]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L200
[f-arch-204]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L203-L205
[f-arch-206]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L206
[f-arch-209]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L209
[f-arch-sec]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L213-L215
[f-arch-214]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L214
[f-arch-217]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L217
[f-arch-222]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L221-L222
[f-arch-229]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L229-L241
[f-arch-232]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L232
[f-arch-236]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L236
[f-arch-241]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/.github/ARCHITECTURE.md#L239-L241
[f-agent]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/agent.ts#L5-L41
[f-models]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/models.ts#L5-L13
[f-instr-pipe]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/instructions.ts#L81-L89
[f-instr-review]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/instructions.ts#L99-L101
[f-instr-deliver]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/instructions.ts#L103-L110
[f-instr-learn]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/instructions.ts#L112-L116
[f-linear]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/channels/linear.ts#L5-L32
[f-gh-hitl]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/channels/github.ts#L77-L83
[f-intake-task2]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/channels/intake.ts#L83-L88
[f-intake-post]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/channels/intake.ts#L161-L226
[f-intake-status]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/channels/intake.ts#L247-L265
[f-ticket]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/intake/ticket.ts#L45-L102
[f-ticket-render]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/intake/ticket.ts#L117-L134
[f-hooks-issue]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/hooks.ts#L74-L108
[f-intake-task]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/hooks.ts#L115-L120
[f-hooks-ci-task]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/hooks.ts#L122-L147
[f-hooks-ci]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/hooks.ts#L168-L191
[f-hooks-comment]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/hooks.ts#L199-L214
[f-hooks-pr]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/hooks.ts#L259-L271
[f-trust-auto]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/trust.ts#L3-L17
[f-trust-stamp]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/trust.ts#L19-L43
[f-appr-head]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/approval.ts#L20-L42
[f-appr-write]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/approval.ts#L55-L92
[f-ship]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/approval.ts#L106-L118
[f-shell]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/approval.ts#L204-L229
[f-push]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/approval.ts#L261-L283
[f-lease-scopes]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/lease.ts#L54-L88
[f-lease-policy]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/lease.ts#L478-L534
[f-lease-to]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/lease.ts#L561-L563
[f-egress]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/egress.ts#L63-L165
[f-init]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/repo-sandbox.ts#L143-L219
[f-ps-head]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/push-signed.ts#L6-L38
[f-ps-60]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/github/push-signed.ts#L60
[f-lane]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/triage/decisions.ts#L274-L287
[f-thresh]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/triage/decisions.ts#L115-L121
[f-dec-q]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/triage/decisions.ts#L205-L241
[f-pretriage-to]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/triage/pretriage.ts#L36
[f-pretriage-dyn]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/instructions/pretriage.ts#L12-L17
[f-schemas]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/stations/schemas.ts#L139-L214
[f-schemas-impl]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/stations/schemas.ts#L260-L275
[f-schemas-rev]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/stations/schemas.ts#L289-L342
[f-result]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/stations/result.ts#L32-L50
[f-run-impl]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/tools/run_implementer.ts#L28-L35
[f-brain]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/lib/memory/brain.ts#L13-L108
[f-prefs]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/memory/preferences.ts
[f-rev-agent]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/subagents/reviewer/agent.ts#L4-L19
[f-rev-sbx]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/subagents/reviewer/sandbox.ts
[f-rev-instr]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/subagents/reviewer/instructions.md#L9-L13
[f-impl-32]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/subagents/implementer/instructions.md#L32
[f-class-15]: https://github.com/vercel-labs/eve-software-factory-template/blob/2e26691237c1e14fcb714fa34ab1dcc0b8de88f6/agent/subagents/classifier/instructions.md#L15

<!-- eve, pinned to 8fae94fd5c6e52dd751f84371c43c6b28594dec2 -->
[e-repo]: https://github.com/vercel/eve/tree/8fae94fd5c6e52dd751f84371c43c6b28594dec2
[e-intro]: https://eve.dev/docs/introduction
[e-hitl]: https://github.com/vercel/eve/blob/8fae94fd5c6e52dd751f84371c43c6b28594dec2/docs/human-in-the-loop.md#L6-L11
[e-pause]: https://github.com/vercel/eve/blob/8fae94fd5c6e52dd751f84371c43c6b28594dec2/docs/_parts/human-in-the-loop/pause-and-resume.md#L3-L8
[e-exec-16]: https://github.com/vercel/eve/blob/8fae94fd5c6e52dd751f84371c43c6b28594dec2/docs/concepts/execution-model-and-durability.mdx#L16
[e-exec-99]: https://github.com/vercel/eve/blob/8fae94fd5c6e52dd751f84371c43c6b28594dec2/docs/concepts/execution-model-and-durability.mdx#L97-L99
[e-exec-109]: https://github.com/vercel/eve/blob/8fae94fd5c6e52dd751f84371c43c6b28594dec2/docs/concepts/execution-model-and-durability.mdx#L109
[e-limits]: https://github.com/vercel/eve/blob/8fae94fd5c6e52dd751f84371c43c6b28594dec2/docs/_parts/agent-config/runtime-limits-and-caching.md#L95-L107
[e-gh-63]: https://github.com/vercel/eve/blob/8fae94fd5c6e52dd751f84371c43c6b28594dec2/docs/channels/github/index.mdx#L63
[e-gh-161]: https://github.com/vercel/eve/blob/8fae94fd5c6e52dd751f84371c43c6b28594dec2/docs/channels/github/index.mdx#L161

<!-- SSSF, pinned to de31374882e7a4e3e5b7bb9bd09e69dc2f779356 -->
[d-license]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/LICENSE
[d-readme-18]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L3-L18
[d-readme-93]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L93-L97
[d-readme-120]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L120-L139
[d-readme-154]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L154-L179
[d-readme-215]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L215-L217
[d-readme-243]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L227-L245
[d-readme-257]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L257-L269
[d-readme-311]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L311
[d-readme-331]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L331
[d-readme-356]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L354-L367
[d-readme-375]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L375-L398
[d-readme-390]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/README.md#L390
[d-howto]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/cookbooks/how_to_prompt_for_the_eng.md#L91
[d-planner]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/prompt_engineering/planner/system.md#L5-L13
[d-sdlc-head]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_simple_sdlc.py#L5-L54
[d-sdlc-req]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_simple_sdlc.py#L78-L80
[d-sdlc-test]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_simple_sdlc.py#L96-L112
[d-sdlc-verified]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_simple_sdlc.py#L140-L174
[d-runner-usage]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/runner.py#L65-L69
[d-runner-phase]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/runner.py#L72-L111
[d-runner-finish]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/runner.py#L114-L142
[d-session-kill]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/session.py#L21-L35
[d-agents-gates]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/agents.py#L24-L186
[d-agents-sid]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/agents.py#L228-L232
[d-gates]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/gates.py#L71-L108
[d-perm]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/permissions.py#L1-L185
[d-git]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/git_helper.py#L43-L53
[d-pi]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/agent_pi.py#L243-L281
[d-utils-env]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/utils.py#L16-L31
[d-utils-prompt]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/utils.py#L55-L63
[d-dt-status]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/data_types.py#L16-L17
[d-dt-timeout]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/data_types.py#L144
[d-quality-ph]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/quality.py#L49-L52
[d-quality-test]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/quality.py#L140-L146
[d-tracer]: https://github.com/disler/super-simple-software-factory/blob/de31374882e7a4e3e5b7bb9bd09e69dc2f779356/.claude/skills/sssf/templates/adws/adw_modules/tracer.py#L141-L162
