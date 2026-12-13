# Factory tools survey, December 2026

This survey extends `C:\Users\Vedank\reports\Autonomous ticket to PR agents.md` and does not repeat it. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md). Checked on 2026-12-04. Repo metadata comes from `gh api repos/<owner>/<repo>` and `/releases` on that day. Code links are pinned to the commit that was read. Mastra Factory, Warp Factories, the OpenHands Software Factory recipe and the Cursor/Grok Build rename were checked on 2026-12-05.

## 1. Summary

- Only Sortie has a durable, tracker-driven pause: the agent writes `blocked` to a file, Sortie parks the issue under a label, and a human gesture releases it with the reply fed into the next Run. It is the model for the `ticket` Ask channel.
- No tool has a Gate that blocks Delivery and that the agent cannot touch. Aider's harness-run test loop and agent-pipeline's CI-plus-reviewer come closest. Sortie runs verification commands itself but hands off even when they fail.
- No tool keeps an Assumption log. Several tools suppress questions, which means they assume and record nothing.
- In most tools the agent opens the PR itself. agent-pipeline and SWE-agent are the exceptions: the harness commits, pushes and opens the PR.
- The market shrank. Jules shuts down on 2026-12-31, the OpenHands resolver was deleted, Sweep and Vibe Kanban have wound down, Cursor became Grok Build and Symphony has had no commits since September.
- Added 2026-12-05: Mastra Factory and Warp Factories. Both gate the plan on a person and leave the merge to a person. In both, "done" and routing are judged by an LLM: Mastra's goal judge reads the builder's own messages, and Warp's gates and transitions are prose the foreman interprets. OpenHands' new "Software Factory" recipe goes the other way: a deterministic watchdog auto-merges a PR once the exact head has passing acceptance statuses.

## 2. Comparison table

Sources for every cell are in the tool's section below. "None" means the source documents none. "Undoc." means the source is silent.

| Tool | Intake | Sandbox | Ask / pause / resume | Caps | Independent verification | Delivery | State across restarts | License, maturity, cost |
|---|---|---|---|---|---|---|---|---|
| **Sandcastle** (baseline) | GitHub Issues, Beads, custom | bwrap, Seatbelt, Docker, Podman, cloud | None. `resumeSession` resumes a captured session | `maxIterations`, idle timeout, `maxTurns`, `maxBudgetUsd` per call | None built in. `sandbox.exec()` lets the harness run a check | Commits on a branch strategy; no PR | Session files captured to the host | MIT, 9.4k stars, v0.18.0 (2026-12-02); free |
| **Sortie** | GitHub, GitLab, Gitea, Linear, **Jira**, file | Plain directory per issue; no containers | Agent writes `blocked` → durable park, `needs-human` label, comment → human removes label → next Run gets `.park` context and the session is resumed. A runtime question only releases the claim; no park. No park timeout | Turns, turn and stall timeouts, concurrency, per-issue sessions, tokens, USD per run and per day/week/month, backoff | Runs `verification_commands` itself, but failure does not block handoff. CI read after handoff | Agent opens the PR and writes `scm.json`; Sortie moves the issue to a handoff state | SQLite: parks, retries and holds survive; in-flight runs re-dispatched | Apache-2.0, 236 stars, v1.32.0 (2026-11-10), very active; free |
| **OpenAI Symphony** | Spec: any tracker. Elixir: Linear, GitHub, Jira Cloud, Asana, GitLab | Directory per issue; Codex's own sandbox | Input request ends the turn as `turn_input_required`; issue held in an in-memory `blocked` map until a human moves it. No answer path | Turns, concurrency, stall timeout 5 min. No budget, no retry cap | None; validation is in the prompt | Agent runs `gh pr create` and can merge | In memory only; rebuilt from tracker | Apache-2.0, 28k stars, v0.0.3 (2026-09-15), "engineering preview"; free + Codex |
| **ElDavoo/agent-pipeline** | GitHub `issues: opened`, dispatch | Ephemeral Actions runner; agent denied git, gh, network | No agent questions. Environment approval for untrusted authors; `agent:stuck` and `agent:stop` labels | Turns per stage, 120-min jobs, 5 open PRs, 10 fix rounds, 2 reviewer rejections | Your CI plus a separate reviewer run with a JSON verdict | **Workflow** commits, pushes, opens PR and **auto-merges** | Labels and comment markers; hourly sweep | MIT, 0 stars, no releases, last push 2026-09-29; Claude subscription |
| **claude-code-action** | `@claude`, assignee, label, `prompt` input | Actions runner; auto mode | None. Each mention is a fresh run seeded from the thread | Only via `claude_args --max-turns` and job `timeout-minutes` | None | Branch plus a prefilled "Create PR" link | GitHub thread only | MIT, 10k stars, v1.0.294 (2026-12-03); API or subscription |
| **Cyrus** | Linear, GitHub, GitLab, Slack, Zulip, Plane | Git worktree on host; optional Claude OS sandbox and egress proxy | `AskUserQuestion` intercepted → Linear `elicitation` with `select`; process blocks on an in-memory promise. No timeout; lost on restart. Follow-ups use `--resume` | `maxTurns` 200 in some paths, optional concurrency; no cost or time cap | Stop hook blocks on uncommitted or unpushed work; CI failures routed back, 3 attempts | Agent opens the PR; marker comment for routing | JSON state file with Claude session ids | Apache-2.0, 925 stars, v0.2.86 (2026-11-25); free self-host, $50-120/mo plans |
| **Linear agent platform** | Delegate, @mention | n/a (protocol) | `elicitation` → `awaitingInput`; reply arrives as `prompted`. No wait timeout documented; `stale` has no documented trigger | 5 s webhook ack, 10 s first activity | n/a | n/a | Linear stores session and activities; agent stores its own runtime state | Hosted; agents are not billable seats |
| **Linear coding sessions** | Assign to Linear, chat, Slack | Linear cloud environments | Undoc. | Workspace and user spend limits | Undoc.; agent re-runs failing tests | PR for review | Undoc. | Closed; tokens at cost + $0.25 per 20-min sandbox block; BYOK |
| **OpenHands** | Resolver deleted Apr 2026. Cloud: `@openhands`, `openhands` label. Agent Canvas automations: label-triggered cron scans (Software Factory recipe) | Docker runtime; Canvas: per-conversation Docker or worktrees on the host | SDK `ask_user` ends the turn; the pending question is read from the event log, so it survives a restart. No timeout | SDK: 500 iterations, budget per run, stuck detection. Recipe: 5-min scans | Old resolver: same LLM judged its own patch. Recipe: a reviewer agent on the exact head; the watchdog needs `software-factory/tests` and `software-factory/review` success on that head | Recipe: developer agent opens the PR; **deterministic watchdog squash-merges** a SHA-pinned head | SDK `persistence_dir`, resume by id | MIT, 95k stars, v1.49.0 (2026-12-05) |
| **Open SWE (now "Robin")** | `@robin-agent` on GitHub, Slack, Linear | LangSmith sandbox per thread | Reply tool; the follow-up becomes a new run on the same thread. Push guard needs approval for protected paths | Recursion limit 5,000; GitHub API budget | Separate reviewer graph; human review in Slack | Agent opens a draft PR | LangGraph checkpointer, TTL 43200 | MIT, 11k stars; tied to LangSmith; no outside contributions |
| **SWE-agent** | GitHub issue URL | SWE-ReX Docker or Modal | Human only as a stand-in model | $3 per instance, 1,800 s, call limit | None | Harness opens a draft PR (`open_pr`) after eligibility checks | Skips finished instances | MIT, 21k stars, v1.1.0 (2025-05); superseded by mini-swe-agent |
| **Sweep** | Legacy `sweep` issue label | Undoc. (not analysed) | Not analysed | Not analysed | Not analysed | Not analysed | Not analysed | Non-OSI "EE" licence; pivoted to a JetBrains plugin; last push 2025-09 |
| **Vibe Kanban** | Kanban issues → workspaces | Worktree per workspace on host | Approvals and `AskUserQuestion` shown in the UI; process blocks up to 10 h; held in memory. Follow-ups use `--resume` | Undoc. | None; human diff review | `gh` PR, optional draft | Running executions marked failed on startup | Apache-2.0, 29k stars, v0.1.47 (2026-11-29); company shut down, community-maintained |
| **Ralph loops** (frankbria, snarktank, Huntley) | Prompt and plan files; frankbria adds GitHub issue, Beads, PRD | Host; frankbria optional Docker or E2B | frankbria detects questions and injects "choose the most conservative default". No pause | frankbria: calls/hour, 15-min call timeout, circuit breaker. snarktank: 10 iterations | None; the model decides completion | frankbria optional PR; others commit or push | Plan files; frankbria saves session id | MIT (Huntley: no licence); 9.7k / 22k / 1.8k stars |
| **Aider** | CLI `--message`, `--watch-files` | None | `confirm_ask` or `--yes-always`; no pause | 3 reflections | **Harness** runs lint and `--test-cmd`, feeds errors back | Auto-commit to the current branch | Optional chat history | Apache-2.0, 50k stars, v0.86.0 (2025-08), slowing |
| **Devin** | Slack, Linear, **Jira**, GitHub PRs | VM from a machine snapshot | Confidence score; below green waits for approval. Otherwise auto-proceeds after 30 s. Sleep and wake in the thread; 14-day resume window | ACU budgets; running sessions sleep at the limit | Devin Review (separate product); CI visibility | Opens PR with repo template | Hosted session | Closed, GA; $0-200/mo plus usage |
| **Google Jules** | Web, `jules` label, API | VM | Plan gate that auto-approves on an undocumented timer; API approval opt-in | 15-300 tasks/day by plan | Critic and Planning Critic agents; CI Fixer | Branch or PR; API `AUTO_CREATE_PR` | Hosted | Closed; **winds down 2026-12-31** |
| **Copilot cloud agent** | Issues, Agents tab, Slack, Teams, Linear, **Jira**, Azure Boards | Actions runner or cloud sandbox; firewall | Does not ask and wait: no user under cloud agent, so `ask_user` is useless and "ask" becomes "deny". Each PR comment starts a new session | 59 min per Actions session | Workflows wait for a human "Approve and run"; cannot approve or merge its own PR | `copilot/` branch, one PR per task | Context carried per PR | Closed; AI credits + Actions minutes |
| **Factory droids** | Linear, Jira, Slack, GitHub Actions, webhook, schedule | Sandbox config (filesystem + network); network allowlist; Droid Computers; worktrees | Spec Mode and Missions ask and wait; `droid exec` stops non-zero on an action above its autonomy level ("cannot collect an interactive approval"); `ask_user` over JSON-RPC; TUI network prompt auto-denies after 60 s | Autonomy levels `off`/`low`/`medium`/`high`; review CI turn caps (100/40); monthly credit cap; exec turn and budget caps undoc. | Missions validation workers per milestone (separate model); Droid Review check can gate merges via branch rules | Agent opens PR at `--auto medium`; docs advise your script commits and pushes; bot is PR author | `--session-id` resume, `--fork`; sessions synced to web | Closed, very active; plans + usage |
| **Pogon** | Prompt, GitHub and Linear issues, Slack @mention, CLI runner | Git worktree per task on your machine, or a cloud Linux machine; no container | Approvals and questions wait in a queue; pings desktop, phone, Slack; answer with one key; no timeout documented | Cloud: 2 h per run, 3 tasks per machine; local up to 8 slots; CI-fix loop gives up after 3 rounds | None of its own; GitHub checks on the PR; agent fixes failures; "Done" = PR merged or closed | **Harness pushes and opens the draft PR**; never pushes to default branch | Branch keeps work; follow-ups resume same session; app restart stops local runs | App closed; runner Apache-2.0 (5 stars); v0.1.33 (2026-11-30); free local, $19 / $89 per workspace |
| **Codex cloud** | Apps, CLI, Linear, Slack; GitHub review only | Container, network off in the agent phase by default | Undoc. | Best-of-N 1-4 | None documented | User opens PR from the diff | Container cached 12 h | Closed; ChatGPT plan credits |
| **Grok Build (was Cursor)** | Web, Slack, GitHub, Bitbucket, Linear, API; `@Cursor` becomes `@Build` on 2026-12-07 | Cloud VM; internet open by default, allowlist optional; self-hosted machines | Never asks before a command: Cloud Agents "auto-runs all terminal commands". Question and pause behaviour undoc. | Spend limit | None; artifacts for a human | Branch and PR per repo | Undoc. | Closed; model rates |
| **Mastra Factory** | GitHub issues and PRs, Linear, Jira, Slack | Sandbox per session: Mastra platform, E2B, other Mastra providers, or local; pauses after 5 idle min (default), resumes with files and dependencies | `ask_user` suspends the run "until they answer", in the UI or the Slack thread; plans wait on `submit_plan`. No timeout | Building goal `maxRuns` 20, then waits for a person; sandbox 2 vCPU / 1 GB default; no budget cap documented | Separate review session on the PR. Building's "done" is judged by an LLM from the builder's messages. Optional self-review phase blocks the PR until a reviewer approves that head | Agent opens the PR through a Factory tool; people merge | Postgres; `ask_user` persists run state; restart behaviour of a parked question undoc. | Apache-2.0 (the whole `@mastra/factory` package), v0.32.0 (2026-12-02), very active; platform $0-250/mo plus compute, or self-host |
| **Warp Factories** | Slack, Teams, GitHub, GitLab, Azure DevOps, Linear, Jira, webhooks, schedules, MCP, API | One cloud agent run per worker: Warp-hosted, or self-hosted Docker, Kubernetes or host (Enterprise); idle timeout 10 min default | Workers ask through the foreman, in the thread where work began; blueprint `gates` wait; "An unanswered question keeps the stage open". No timeout | Worker idle timeout 1-60 min; no turn, budget or round caps documented | Optional separate review worker (the default worker reviews itself); review verdicts "advisory"; scorers grade sampled runs | Planning worker opens a draft PR; workers never merge; branch protection decides | Work item keeps its identity; transcripts in Warp storage; restart behaviour undoc. | Closed (examples repo MIT); closed beta since 2026-08-18; $0 or $250/team/mo plus $3.00-3.50 per agent hour plus inference |
| **Claude Code cloud scheduled tasks** | Schedule, API, GitHub events | Anthropic cloud or self-hosted | Run "stops and waits" on ask rules or repeated blocks, until someone answers | 100 runs/h per account, 30 fires/h per task | None | `claude/` branches, PR | New session each run | Research preview |
| **Anthropic harness posts** | Spec → feature list | Not covered | Not covered | 5-15 iterations, up to 4 h | Separate skeptical evaluator with sprint contracts | Commits | Files: feature JSON, progress file, git | Posts, not products |

## 3. Tools

### Sandcastle (baseline)

- Session capture and resume already exist. After each iteration, Sandcastle copies the agent's session file to the host. `resumeSession` or `result.resume()` continues it in a new sandbox ([agent-sessions.md](https://github.com/mattpocock/sandcastle/blob/main/docs/guide/agent-sessions.md)). `resumeSession` cannot be combined with `maxIterations > 1` (same page).
- `createSandbox()` keeps a sandbox warm across runs, and `sandbox.exec()` lets the harness run shell commands in it. The docs suggest it for "gating an implement step on a quick verification" ([run.md](https://github.com/mattpocock/sandcastle/blob/main/docs/guide/run.md)). This is the building block for a Gate.
- Structured output (`output: Output.object(...)`) exists only on one-shot `run()`. In v0.18.0, `SandboxRunOptions`, the options for `sandbox.run()` inside a `createSandbox()`, has no `output` field ([createSandbox.ts@v0.18.0](https://github.com/mattpocock/sandcastle/blob/v0.18.0/src/createSandbox.ts)). So a sequential implement-then-review flow can't get a typed result from the implementer. A workaround is to have the implementer write a JSON file in the worktree, hidden from git, which the harness reads and checks with Zod. A prototype did this; it is in git history at `2cbfe16`. Two other limits: `sandcastle docker build-image` refuses to run without a `.sandcastle/` folder, so a factory kept outside the Target has to use plain `docker build`. And with `cwd` pointing at a Target, Sandcastle still puts worktrees, `.env` and logs under `<target>/.sandcastle/` ([EnvResolver.ts@v0.18.0](https://github.com/mattpocock/sandcastle/blob/v0.18.0/src/EnvResolver.ts), [WorktreeManager.ts@v0.18.0](https://github.com/mattpocock/sandcastle/blob/v0.18.0/src/WorktreeManager.ts)).
- Hooks exist only for setup: `onWorktreeReady` and `onSandboxReady`. There is no post-run hook ([hooks.md](https://github.com/mattpocock/sandcastle/blob/main/docs/guide/hooks.md)).
- `completionSignal` ends the loop; `idleTimeoutSeconds` fails a stuck agent ([iterations.md](https://github.com/mattpocock/sandcastle/blob/main/docs/guide/iterations.md)). `maxBudgetUsd` and `maxTurns` arrived in v0.17.0 ([release](https://github.com/mattpocock/sandcastle/releases/tag/v0.17.0)).

### Sortie

Prefix S = `https://github.com/sortie-ai/sortie/blob/cd3edb6bd515096df2eb0e5a92183442e2d98dec/`.

- **Intake:** GitHub, GitLab, Gitea, Linear, Jira and a local file tracker (S`README.md#L33`, S`docs/workflow-reference.md#L179`). Jira handoff uses the transitions API, matched by status name (S`docs/decisions/0007-handoff-state-and-tracker-writes.md`).
- **Sandbox:** one reusable directory per issue (S`docs/architecture/09-workspace-management-and-safety.md`). Strong sandboxing is a stated non-goal (S`docs/architecture/02-goals-and-non-goals.md#L22`).
- **Ask, pause, resume:**
  - The agent writes `blocked` and up to 1024 bytes of reason to `.sortie/status`. Sortie reads it after each turn and stops without retrying (S`docs/agent-to-orchestrator-protocol.md#L117-L126`).
  - Sortie records a durable park in SQLite and adds the `needs-human` label (S`docs/architecture/19-failure-model-and-recovery-strategy.md#L93`). A `tracker_comment` notification can post the reason (S`docs/agent-to-orchestrator-protocol.md#L248`).
  - A human releases the park by removing the label or changing the state (S`docs/decisions/0022-release-a-parked-issue-on-a-human-gesture.md`).
  - The next Run gets a `.park` context: the reason, the gesture and comments posted since. Sortie resumes the earlier session if it can, otherwise starts fresh (S`docs/workflow-reference.md#L5299-L5322`).
  - If the agent runtime itself asks a question, Sortie refuses it and ends the attempt as `turn_input_required`, not retried (S`docs/decisions/0025-refuse-agent-requests-only-a-human-could-answer.md`). This does not park the issue. The claim is released, no label is added, and the run is recorded as `needs_person` (S`docs/decisions/0025-refuse-agent-requests-only-a-human-could-answer.md#L65`, `#L89`, S`internal/orchestrator/exit.go#L1539-L1543`, S`internal/orchestrator/run_outcome.go#L35-L37`).
  - After 3 Runs in a row with no work, the issue is parked too (S`docs/architecture/19-failure-model-and-recovery-strategy.md#L89`).
  - A park has no documented timeout.
- **Caps:** `max_turns` 20, turn timeout 1 h, stall timeout 5 min, 10 concurrent agents, `max_sessions` per issue, `max_tokens`, `max_cost_usd`, and USD caps per day, week and month (S`docs/workflow-reference.md#L527-L542`).
- **Verification:** opt-in `self_review` runs `verification_commands` in the harness, then asks the agent for a verdict, up to 3 rounds (S`docs/workflow-reference.md#L584-L620`). A failing command keeps "the degrade-not-fail disposition", so handoff still happens (S`docs/architecture/21-reference-algorithms.md#L985-L992`). Handoff is withheld only when git shows no work (S`docs/decisions/0020-withhold-handoff-on-observed-absence-of-work.md`).
- **Delivery:** the agent creates the PR and records it in `.sortie/scm.json` (S`docs/architecture/13-pr-review-comment-feedback-contract.md#L17`).
- **Restarts:** parks, retries and holds survive in SQLite; in-flight issues are dispatched again (S`docs/architecture/19-failure-model-and-recovery-strategy.md#L126-L148`).
- **Agents:** `claude-code`, `codex`, `agent-client-protocol`, `mock` and the deprecated `copilot-cli`. `agent.command` can point any of the subprocess kinds at any program, but that program must speak the kind's wire format (S`docs/workflow-reference.md#L525-L526`). So a plain script cannot be the agent. It can if it speaks the Agent Client Protocol (JSON-RPC over stdio) or Claude Code's `stream-json`. Otherwise a new kind is a Go package (S`docs/agent-adapter-howto.md#L5-L9`, S`docs/decisions/0029-adopt-agent-client-protocol-as-a-generic-agent-transport.md#L48-L52`).
- **Shortcomings:** no container sandbox, a non-blocking gate, a very large configuration surface (the workflow reference is about 6,600 lines), and no park timeout.

### OpenAI Symphony

Prefix Y = `https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/`.

- **Intake:** the spec is tracker-agnostic (Y`SPEC.md#L375-L400`). The Elixir version ships Linear, GitHub, Jira Cloud, Asana and GitLab (Y`elixir/README.md#L16-L17`).
- **Ask, pause:** the spec says input requests "MUST NOT leave a run stalled indefinitely" (Y`SPEC.md#L1065-L1141`). In Elixir, non-approval input ends the turn as `turn_input_required` (Y`elixir/lib/symphony_elixir/codex/app_server.ex#L515-L523`). The issue then sits in an in-memory `blocked` map (Y`elixir/lib/symphony_elixir/orchestrator.ex#L234-L240`). It is released only when a human moves or reassigns it (Y`elixir/lib/symphony_elixir/orchestrator.ex#L456-L474`). The sample prompt says "Do not ask a human" (Y`elixir/WORKFLOW.md#L69-L70`).
- **Caps:** turns, concurrency, 5-minute stall timeout, exponential backoff (Y`SPEC.md#L444-L461`, `#L790-L830`). There is no budget and no retry cap.
- **Verification and delivery:** both are agent instructions. The `push` skill runs `gh pr create` (Y`.codex/skills/push/SKILL.md#L90`).
- **Restarts:** state is in memory by design (Y`SPEC.md#L1690-L1704`).
- **Maturity:** "low-key engineering preview" (Y`README.md#L11`). No commits since 2026-09-15.

### ElDavoo/agent-pipeline

Prefix AP = `https://github.com/ElDavoo/agent-pipeline/blob/6ee686e/`.

- **Intake:** `issues: opened` or a manual dispatch (AP`.github/workflows/agent-plan.yml#L23-L30`).
- **Isolation:** the agent is denied `gh`, `curl`, `ssh`, `git push`, `git config`, WebFetch and WebSearch. The workflow does all git work (AP`.github/workflows/agent-implement.yml#L280-L285`).
- **Human touchpoints:** the `agent-approval` Environment holds jobs when the issue author lacks write access (AP`.github/workflows/agent-implement.yml#L76-L84`). The `agent:stop` label is a kill switch (AP`.github/workflows/agent-stop.yml`). An `agent:stuck` label hands off to a human (AP`.github/workflows/agent-fix.yml#L150-L177`). The agent has no way to ask.
- **Caps:** 300 turns to implement, 120-minute jobs, 5 open PRs, 10 fix rounds with round 9 as an "assume the approach is wrong" escalation, 2 reviewer rejections (AP`.github/workflows/agent-fix.yml#L133-L145`, AP`.github/workflows/agent-review.yml#L285`).
- **Verification:** CI failure logs feed the fix loop (AP`.github/workflows/agent-fix-ci.yml`). A separate review run returns a schema-checked verdict (AP`.github/workflows/agent-review.yml#L99-L184`). The local `agent-gates.sh` is a stub and not enforced (AP`.github/scripts/agent-gates.sh#L61`).
- **Delivery:** `gh pr create` then `gh pr merge --auto --squash` (AP`.github/workflows/agent-implement.yml#L391-L406`). No human merges.

### Claude Code GitHub Action

Prefix CCA = `https://github.com/anthropics/claude-code-action/blob/8691f69/`.

- A follow-up `@claude` starts fresh. The prompt is rebuilt from the issue body and comments (CCA`src/create-prompt/index.ts#L552-L560`). A `session_id` output exists but the action never uses it (CCA`action.yml#L193-L195`).
- On an issue, each run makes a new `claude/issue-N-<timestamp>` branch (CCA`src/utils/branch-template.ts#L108`).
- It updates one tracking comment with progress (CCA`docs/faq.md#L105`).
- `max_turns` and `timeout_minutes` inputs were removed; use `claude_args` and the job's `timeout-minutes` (CCA`docs/migration-guide.md#L23-L29`).
- Delivery is a prefilled "Create a PR" link, not a PR (CCA`src/entrypoints/update-comment-link.ts#L163-L164`).

### Cyrus

Prefix C = `https://github.com/cyrusagents/cyrus/blob/6c93902fc349e76abf395591a56eb8924bea8aa3/`.

- **Intake:** event transports for Linear, GitHub, GitLab, Slack, Zulip and Plane ([packages](https://github.com/cyrusagents/cyrus/tree/6c93902fc349e76abf395591a56eb8924bea8aa3/packages)). There is no Jira transport.
- **Isolation:** one git worktree per issue (C`packages/edge-worker/src/GitService.ts#L880-L914`). There is an optional Claude OS sandbox with `denyRead: ["~/"]` and an egress proxy (C`packages/edge-worker/src/RunnerConfigBuilder.ts#L656-L700`).
- **Ask, pause, resume:**
  - `AskUserQuestion` is intercepted in `canUseTool` (C`packages/claude-runner/src/ClaudeRunner.ts#L294-L360`). It posts a Linear `elicitation` with the `select` signal and waits on a promise in an in-memory `Map` (C`packages/edge-worker/src/AskUserQuestionHandler.ts#L75`, `#L140-L220`).
  - The Claude process stays alive during the wait. There is no timeout.
  - Later messages resume with SDK `resume: claudeSessionId` (C`packages/edge-worker/src/EdgeWorker.ts#L975-L1010`).
- **State:** session ids and workspaces go to `~/.cyrus/state/edge-worker-state.json` (C`packages/core/src/PersistenceManager.ts#L13-L102`). Pending questions are not saved.
- **Verification:** the `verify-and-ship` skill is run by the agent (C`skills/verify-and-ship/SKILL.md`). The harness adds a Stop hook that blocks once on uncommitted or unpushed work (C`packages/edge-worker/src/RunnerConfigBuilder.ts#L770-L860`). It also sends CI failures back to the agent, up to 3 times per PR (C`packages/edge-worker/src/GitHubCiRouter.ts#L140-L218`).
- **Delivery:** the agent opens the PR; a hook adds `<!-- generated-by-cyrus -->` (C`packages/edge-worker/src/hooks/PrMarkerHook.ts`).
- **Cost:** Community is free; Pro $50/mo; Team $120/mo ([pricing](https://atcyrus.com/pricing)).

### Linear agent platform and coding sessions

- **Protocol:** the docs list six session states: `pending`, `active`, `error`, `awaitingInput`, `complete` and `stale`. Webhooks need a reply within 5 s, and the first activity is due within 10 s ([agent-interaction](https://linear.app/developers/agent-interaction)). The GraphQL schema adds a seventh, `stopping` ([schema.graphql@63a5eab](https://github.com/linear/linear/blob/63a5eabc37c5798436cbd002e93a989bbd3a6c2b/packages/sdk/src/schema.graphql#L981-L989)).
- **Asking:** `select` offers options on an elicitation. A picked option arrives as a normal prompt, and free text dismisses the elicitation ([agent-signals](https://linear.app/developers/agent-signals)). No `awaitingInput` timeout is documented. For `stale`, the schema says only that entering it clears the plan, and that a session update makes a stale session active again. What makes a session stale, and when, is not documented ([schema.graphql@63a5eab](https://github.com/linear/linear/blob/63a5eabc37c5798436cbd002e93a989bbd3a6c2b/packages/sdk/src/schema.graphql#L695), `#L1021`).
- **Coding sessions:** they return a diff, then a PR ([2026-06-11](https://linear.app/changelog/2026-06-11-coding-sessions), [2026-09-24](https://linear.app/changelog/2026-09-24-new-controls-for-linear-coding-agent)). Environments can re-run failed tests. They cost $0.25 per 20-minute sandbox block, with workspace and user spend limits ([2026-08-20](https://linear.app/changelog/2026-08-20-coding-environments)). BYOK arrived on [2026-11-12](https://linear.app/changelog/2026-11-12-bring-your-own-key).
- **Undocumented:** ask behaviour, timeouts and resume for coding sessions. The docs link `linear.app/docs/coding-sessions` returned 404.

### OpenHands

- **Resolver:** [PR #14062](https://github.com/OpenHands/OpenHands/pull/14062) ("Removed the V0 resolver", merged 2026-04-23) deleted it. Cloud now has a built-in resolver on `@openhands` or the `openhands` label ([docs](https://docs.openhands.dev/enterprise/integrations/github.md)).
- **How the old resolver judged success:** `guess_success` asked an LLM, with the same config as the agent, to judge the patch and the agent's last message. It ran no tests ([issue_definitions.py](https://github.com/OpenHands/OpenHands/blob/7bc3300981/openhands/resolver/interfaces/issue_definitions.py), [prompt](https://github.com/OpenHands/OpenHands/blob/7bc3300981/openhands/resolver/prompts/guess_success/issue-success-check.jinja)). On success it opened a draft PR; on failure it pushed a branch ([workflow](https://github.com/OpenHands/OpenHands/blob/7bc3300981/.github/workflows/openhands-resolver.yml)).
- **SDK `ask_user`:** asks one question with 2-4 options and ends the turn. The pending question is read from the event log, "so a restart cannot lose a question" ([ask_user.py](https://github.com/OpenHands/software-agent-sdk/blob/6295d70fdb/openhands-sdk/openhands/sdk/event/ask_user.py)). No timeout is documented.
- **Caps:** `max_iteration_per_run` 500, `max_budget_per_run` ([local_conversation.py](https://github.com/OpenHands/software-agent-sdk/blob/6295d70fdb/openhands-sdk/openhands/sdk/conversation/impl/local_conversation.py)).
- **Persistence:** conversations persist and resume by id ([docs](https://docs.openhands.dev/sdk/guides/convo-persistence.md)).
- **Agent Canvas (added 2026-12-05):** "the new face of OpenHands", a local visual workspace. It runs Claude Code, Codex, Gemini CLI or the OpenHands agent over ACP, with parallel agents "each isolated in its own git worktree". Automations run from Slack, GitHub, cron, polling or events ([canvas](https://www.openhands.dev/product/canvas)). Canvas releases now ship from the main repo: v1.49.0 on 2026-12-05 (`gh api repos/OpenHands/OpenHands/releases`).
- **The "Software Factory" recipe exists.** It's a docs page plus catalog automations, not a product. Four automations: triage, developer, reviewer and watchdog. Triage sets acceptance criteria and adds `ready-for-dev`; the developer opens a ready-for-review PR on a `factory/issue` branch; the reviewer "checks out the exact PR head ... runs its relevant tests, posts a readable native review, and records exact-head review and test statuses"; the watchdog "merges only a current branch with passing independent acceptance statuses and passing Actions runs when present" ([software factory](https://docs.openhands.dev/openhands/usage/use-cases/software-factory)). Each role gets its own scoped token: the reviewer can write statuses but not push (same page). A `/software-factory` skill builds it ([skill](https://github.com/OpenHands/extensions/blob/133cb242f74f61bc1c631aa8f251a2f9d5cc0836/skills/software-factory/README.md)), and the watchdog is an opt-in add-on: the skill must "confirm the user wants the agent to merge pull requests itself" ([SKILL.md#L353-L356](https://github.com/OpenHands/extensions/blob/133cb242f74f61bc1c631aa8f251a2f9d5cc0836/skills/software-factory/SKILL.md#L353-L356)).
- **The watchdog's merge logic** ([worker.py#L43-L79](https://github.com/OpenHands/extensions/blob/133cb242f74f61bc1c631aa8f251a2f9d5cc0836/skills/github-delivery-watchdog/scripts/worker.py#L43-L79)). It's a plain script on a 5-minute cron that "creates no agent or conversation" ([SKILL.md](https://github.com/OpenHands/extensions/blob/133cb242f74f61bc1c631aa8f251a2f9d5cc0836/skills/github-delivery-watchdog/SKILL.md), [manifest](https://github.com/OpenHands/extensions/blob/133cb242f74f61bc1c631aa8f251a2f9d5cc0836/automations/catalog/github-delivery-watchdog/manifest.json)). For each open PR it merges only when all of these hold:
  - the PR is open, non-draft, targets the base branch, its branch matches `<prefix>-<number>`, GitHub says `mergeable`, and the head is still the SHA it read;
  - `software-factory/tests` and `software-factory/review` are `success` on that SHA, and so is every other commit status;
  - every latest Actions run on that SHA completed with `success`, and any `required_workflow_ids` ran. Errors and missing data fail closed;
  - the branch is not behind the base. If it is, the watchdog calls `update-branch` with the expected SHA, re-adds the review label and stops, so the new head needs fresh review and tests;
  - then it squash-merges with `sha` set, so a head that moved in between is refused.
  "Branch protection remains GitHub's final merge gate" (SKILL.md).
- **Who posts the acceptance statuses is the weak point.** When the watchdog landed (2026-09-16), the reviewer *agent* was told to "set commit status `software-factory/review` to success only for an `✅ APPROVED` verdict" and `software-factory/tests` "only when the relevant checks and tests pass" ([worker.py@ee187df#L43-L47](https://github.com/OpenHands/extensions/blob/ee187dfb84efe78b9da763e58eb156fc8dfe78eb/skills/github-pr-reviewer/scripts/worker.py#L43-L47)). So the "independent" evidence was an LLM's say-so. The current reviewer prompt says the reverse: "Do not create commit statuses or Checks" ([main.py#L1023-L1024](https://github.com/OpenHands/extensions/blob/133cb242f74f61bc1c631aa8f251a2f9d5cc0836/skills/github-pr-reviewer/scripts/main.py#L1023-L1024)). I found no code in the extensions repo that still posts the two statuses. So, as shipped today, the watchdog merges only if your own CI posts them. The docs page still says the reviewer records them. Not tested.
- **Reconciling with the resolver:** both claims hold. The V0 resolver (a GitHub Action) was deleted in April ([PR #14062](https://github.com/OpenHands/OpenHands/pull/14062)). The factory is a separate, newer set of Canvas automations in `OpenHands/extensions` (MIT, 192 stars, pushed 2026-12-05).
- **Not checked first-hand:** the Daytona article's claims that confirmation policies add human approval and that the open-source edition is single-user with "no persistent state" ([Daytona note](2026-12-daytona-seven-factories.md), secondary).

### Open SWE (now "Robin")

- **Status:** retitled "Robin", an "open-source software factory built on Deep Agents". It does not accept outside contributions, and self-deploying requires Managed Deep Agents ([README](https://github.com/langchain-ai/open-swe/blob/c3e50c49b7/README.md)).
- **Asking:** the old LangGraph `interrupt()` plan approval is gone. The agent asks through its reply tool, and the human's follow-up becomes a new run on the same thread ([inbox.py](https://github.com/langchain-ai/open-swe/blob/c3e50c49b7/openswe/threads/inbox.py)).
- **Push guard:** a push that touches protected paths is blocked until an approval for that fingerprint is recorded ([workflow_push_guard.py](https://github.com/langchain-ai/open-swe/blob/c3e50c49b7/openswe/middleware/workflow_push_guard.py)).
- **Verification:** a separate reviewer graph, plus human review before merge ([human-review.md](https://github.com/langchain-ai/open-swe/blob/c3e50c49b7/docs/reference/human-review.md)).
- **Delivery:** the agent opens the draft PR itself ([CUSTOMIZATION.md](https://github.com/langchain-ai/open-swe/blob/c3e50c49b7/docs/CUSTOMIZATION.md)).

### SWE-agent

- **Status:** the README says mini-swe-agent "has superseded" it ([README](https://github.com/SWE-agent/SWE-agent/blob/3ea751c087/README.md)).
- **Caps:** `per_instance_cost_limit` of 3.0 ([models.py](https://github.com/SWE-agent/SWE-agent/blob/3ea751c087/sweagent/agent/models.py)).
- **Delivery:** the `open_pr` hook, run by the harness, opens a draft PR. It skips the PR when there is no submission, when the issue is closed, assigned or locked, or when a commit already references the issue ([open_pr.py](https://github.com/SWE-agent/SWE-agent/blob/3ea751c087/sweagent/run/hooks/open_pr.py)).

### Sweep

- The README says "We're now building an AI coding assistant for JetBrains" ([README](https://github.com/sweepai/sweep/blob/a8b8b67bda/README.md)).
- The licence is the Sweep Enterprise Edition licence, which is not OSI. Commercial use needs a subscription ([LICENSE](https://github.com/sweepai/sweep/blob/a8b8b67bda/LICENSE)).
- The legacy bot triggered on a `sweep` label ([server.py#L55](https://github.com/sweepai/sweep/blob/a8b8b67bda/sweepai/config/server.py#L55)). Its mechanics were not analysed, because it is unmaintained.

### Vibe Kanban

- **Status:** "Vibe Kanban is sunsetting" ([README](https://github.com/BloopAI/vibe-kanban/blob/85f224ca8c/README.md)). The company is shutting down, and the project continues as community-maintained ([announcement](https://www.vibekanban.com/blog/shutdown)).
- **Isolation:** a worktree and branch per workspace ([worktree_manager.rs](https://github.com/BloopAI/vibe-kanban/blob/85f224ca8c/crates/worktree-manager/src/worktree_manager.rs)). No container sandbox was found.
- **Asking:** the agent blocks on an approval or question answer for up to `APPROVAL_TIMEOUT_SECONDS = 36000` ([approvals.rs](https://github.com/BloopAI/vibe-kanban/blob/85f224ca8c/crates/utils/src/approvals.rs)). Pending approvals are held in an in-memory `DashMap` ([services/approvals.rs](https://github.com/BloopAI/vibe-kanban/blob/85f224ca8c/crates/services/src/services/approvals.rs)).
- **Resume:** follow-ups use `claude --resume <session_id>` ([claude.rs#L371](https://github.com/BloopAI/vibe-kanban/blob/85f224ca8c/crates/executors/src/executors/claude.rs#L371)).
- **Delivery:** PRs through `gh`, optionally as drafts ([cli.rs](https://github.com/BloopAI/vibe-kanban/blob/85f224ca8c/crates/git-host/src/github/cli.rs)).

### Ralph-loop implementations

- **frankbria/ralph-claude-code:**
  - Exit detection combines several signals ([ralph_loop.sh#L1003-L1105](https://github.com/frankbria/ralph-claude-code/blob/32cad55/ralph_loop.sh#L1003-L1105)).
  - A circuit breaker opens after 3 loops with no progress or 5 with the same error ([circuit_breaker.sh](https://github.com/frankbria/ralph-claude-code/blob/32cad55/lib/circuit_breaker.sh#L11-L27)).
  - It saves the session id for `--resume`.
  - It detects questions such as "should I" and injects "choose the most conservative default" ([response_analyzer.sh](https://github.com/frankbria/ralph-claude-code/blob/32cad55/lib/response_analyzer.sh#L26-L51)).
  - PR creation is optional ([github_lifecycle.sh](https://github.com/frankbria/ralph-claude-code/blob/32cad55/lib/github_lifecycle.sh#L386-L405)).
- **snarktank/ralph:** defaults to 10 iterations and stops on `<promise>COMPLETE</promise>`. State lives in `prd.json` stories with `passes` flags. Tests run only because the prompt asks for them ([ralph.sh](https://github.com/snarktank/ralph/blob/6c53cb0/ralph.sh), [prompt.md](https://github.com/snarktank/ralph/blob/6c53cb0/prompt.md)). The PRD skill asks 3-5 questions before the loop starts ([SKILL.md](https://github.com/snarktank/ralph/blob/6c53cb0/skills/prd/SKILL.md)).
- **Huntley:** the original loop has no exit condition ([ghuntley.com/ralph](https://ghuntley.com/ralph/)). The repo pushes after every iteration and has no licence ([loop.sh](https://github.com/ghuntley/how-to-ralph-wiggum/blob/88d488a/files/loop.sh)).

### Aider

- With `--auto-test`, the harness runs `--test-cmd` after edits. Lint runs by default ([lint-test docs](https://aider.chat/docs/usage/lint-test.html)).
- Errors go back to the model, up to `max_reflections = 3` ([base_coder.py](https://github.com/Aider-AI/aider/blob/main/aider/coders/base_coder.py)). This is a real harness-run check, though not a blocking Gate.
- Its Python API is "not officially supported" ([scripting](https://aider.chat/docs/scripting.html)). There has been no release since 2025-08.

### Devin

- **Intake:** Jira via Rovo or a service user, with assign, a `devin` label or a mention ([jira](https://docs.devin.ai/integrations/jira.md)). Linear triggers fire only on the transition into a matching state ([linear](https://docs.devin.ai/integrations/linear.md)).
- **Asking:**
  - Below a green confidence score, Devin waits for approval. Tickets can be scored without starting sessions ([2025 notes](https://docs.devin.ai/release-notes/2025.md)).
  - Without "Wait for my approval", Devin proceeds after 30 s (same page).
  - Jira cards show Devin's question, and the reply goes back to the same session ([jira](https://docs.devin.ai/integrations/jira.md)).
- **Pause:** sleeping sessions can be resumed for 14 days ([2026 notes](https://docs.devin.ai/release-notes/2026.md)). At a budget limit, "running sessions sleep" ([budgets](https://docs.devin.ai/admin/billing/budgets.md)).
- **Verification:** Devin Review is a separate review product ([devin-review](https://docs.devin.ai/work-with-devin/devin-review.md)).
- **Pricing:** $0-200/mo plus usage at API prices ([pricing](https://devin.ai/pricing)).

### Google Jules

- **Status:** "Jules will wind down on December 31, 2026." It has been read-only since 2026-11-11 ([changelog](https://jules.google/docs/changelog/)). The changelog page embeds an export prompt and script; do not run it.
- **Plan gate:** Jules writes no code until the plan is approved, but "will eventually auto-approve the plan, which is set on a timer". The timer's length is undocumented ([review-plan](https://jules.google/docs/review-plan/)).
- **Critics:** a Critic, a Planning Critic and a CI Fixer were added in 2025-2026 ([changelog](https://jules.google/docs/changelog/)).
- **jules-action:** `google-labs-code/jules-action` now returns 404.

### GitHub Copilot cloud agent

- **Caps:** 59 minutes per Actions session ([about](https://docs.github.com/copilot/concepts/about-copilot-coding-agent)).
- **Follow-ups:** new comments on the assigned issue are ignored. PR comments start sessions that "remember context" from earlier ones ([use cloud agent](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-on-github)).
- **Verification:** workflows wait for a write-access user to click "Approve and run workflows" ([review PRs](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/review-copilot-prs)).
- **Rules the agent cannot break:** it cannot approve or merge its own PR, and the requester's approval does not count toward required reviews ([risks](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations)).
- **Asking:** it does not ask and wait. "Under cloud agent there is no user, so `ask_user` does not produce a useful result", and a hook's "ask" decision "is treated as 'deny'" ([hooks reference](https://docs.github.com/en/copilot/reference/hooks-reference)). You can send follow-up prompts to steer a running session ([research, plan, iterate](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/research-plan-iterate)).
- **Billing:** usage-based billing replaced premium requests on 2026-06-01 ([changelog](https://github.blog/changelog/2026-06-01-updates-to-github-copilot-billing-and-plans/), secondary: seen in a search snippet only).

### Factory droids

- **Headless runs:** `droid exec` is read-only by default. An action above the `--auto` level stops the run with a non-zero exit, because "a one-shot run cannot collect an interactive approval" ([droid-exec](https://docs.factory.com/droid-exec/overview.md)).
- **Protocol:** over stream-jsonrpc, `droid.ask_user` and `droid.request_permission` are requests the client must answer. `-s` resumes a session and `--fork` forks it (same page).
- **Spec Mode:** asks clarifying questions and needs approval before coding ([spec mode](https://docs.factory.com/autonomy-and-safety/specification-mode.md)).
- **Delivery:** in the Linear integration the droid opens the PR ([linear](https://docs.factory.com/delegations/linear.md)).
- **Exit codes don't mean success:** "Exit `0` means Droid finished, not that the task succeeded." Edits made before a permission stop "stay in the working tree" ([droid-exec](https://docs.factory.com/docs/droid-exec/overview)).
- **Autonomy levels** (`off`, `low`, `medium`, `high`) control automatic approval, not which tools exist. `medium` pre-authorizes "reversible workspace changes, pushes, and pull requests". Above the level, an interactive run "asks before continuing" ([auto-run](https://docs.factory.com/docs/autonomy-and-safety/auto-run)). Enterprises can cap the level with `maxAutonomyLevel` ([settings](https://docs.factory.com/docs/droid-cli/settings)).
- **The harness should deliver:** the exec docs advise "Commit and push in your own script steps instead of giving Droid `--auto medium`", and "Check every change with a deterministic tool before you commit it" ([droid-exec](https://docs.factory.com/docs/droid-exec/overview)). This is the vendor's own endorsement of a harness-run Gate and harness-opened PRs.
- **Sandbox timeouts:** in the TUI a network violation shows a domain prompt "with a 60s auto-deny timeout". In `droid exec` violations are "auto-denied without prompting" ([sandbox](https://docs.factory.com/docs/autonomy-and-safety/sandbox)). This is the only documented ask-timeout in the survey: default deny, not default assume.
- **Review that can gate:** Droid Review CI finds candidate issues and validates them before posting. "A clean review can produce a successful check or status, not an approval." It gates merges only if branch rules require it. Caps: `review_candidates_max_turns` 100, `review_validator_max_turns` 40 ([code-review-ci](https://docs.factory.com/docs/automations/code-review-ci)).
- **The requester can approve a bot PR:** the Factory app is the PR author, so under single-approval rules "the requester can still approve a Factory-authored pull request". The docs suggest requiring two human approvals ([delegations](https://docs.factory.com/docs/delegations)).
- **Missions:** plan approval before execution, and "Validation workers run at the end of each milestone", on a separate model (`--validator-model`). Cost floor: "total runs ≈ #features + 2 * #milestones" ([missions planning](https://docs.factory.com/docs/missions/planning)).
- **Undocumented:** how a delegated droid (Slack, Linear, Jira) asks, pauses, times out and resumes. The page says only "Send follow-up instructions through the originating conversation or issue where supported" ([delegations](https://docs.factory.com/docs/delegations)).

### OpenAI Codex cloud

- **Network:** off during the agent phase by default, with an allowlist option. Containers are cached for up to 12 hours ([cloud environment](https://learn.chatgpt.com/docs/environments/cloud-environment.md)).
- **Best-of-N:** `--attempts` 1-4 ([commands](https://learn.chatgpt.com/docs/developer-commands)).
- **Delivery:** the user opens the PR from the diff ([cloud](https://learn.chatgpt.com/docs/cloud.md)).
- **GitHub Action:** `openai/codex-action` lets only write-access users trigger it by default ([action](https://learn.chatgpt.com/docs/github-action.md)).
- **Undocumented:** ask and pause behaviour.

### Grok Build (was Cursor)

- **Rebrand (confirmed 2026-12-05):** the announcement is dated 2026-11-30: "we're bringing SpaceXSI's and Cursor's AI coding products together under one name: Grok Build". SpaceX "completed its acquisition of Cursor" in August. The Cursor app becomes the Grok Build desktop app, and `@Cursor` mentions become `@Build` from 2026-12-07 ([announcement](https://grok.com/news/cursor-is-now-grok-build)). The Cursor changelog carries the banner "Cursor is now Grok Build" ([changelog](https://cursor.com/changelog)).
- **The Daytona article's "Cursor Cloud Agents" is stale:** `cursor.com/docs/cloud-agent` now returns a 308 redirect to `docs.grok.com/build/agents-window/cloud-agent` (checked 2026-12-05). "Cloud Agents" is still the feature's name inside Grok Build ([cloud agent](https://docs.grok.com/build/agents-window/cloud-agent)).
- **Cloud agents:** run in isolated VMs and open a PR in each changed repo. You can take over the agent's desktop and release it back ([cloud agent](https://docs.grok.com/build/agents-window/cloud-agent)).
- **No command approval, open network by default:** Cloud Agents "auto-runs all terminal commands", while the foreground agent "requires user approval for every command". "The agent has internet access by default"; an allowlist mode exists. The page warns of prompt injection "tricking the agent to upload code to malicious websites" ([security and network](https://docs.grok.com/build/agents-window/cloud-agent/security-network)).
- **Undocumented:** whether a cloud agent can ask a question and pause.

### Pogon

Added 2026-12-05. Sources: [docs](https://pogon.build/docs), [approvals](https://pogon.build/docs/approvals), [questions](https://pogon.build/docs/questions), [pull requests](https://pogon.build/docs/pull-requests), [cloud machine](https://pogon.build/docs/cloud-machine), [follow-ups](https://pogon.build/docs/follow-ups), [cli](https://pogon.build/docs/cli), [github](https://pogon.build/docs/github), [linear](https://pogon.build/docs/linear), [pricing](https://pogon.build/pricing), [changelog](https://pogon.build/changelog), [runner repo](https://github.com/pogonbuild/runner).

- **What it is:** "a queue for coding agents". It drives your own installed Claude Code or Codex, "unmodified", with your own subscription. "Pogon never stores" the login. It has Mac and iPhone apps, a Linux/Mac CLI runner (`pogon start --slots`, up to 8), and optional cloud machines. Windows is not listed.
- **Intake:** a prompt, GitHub and Linear issues (press `r`, or delegate/@mention in Linear), Slack @mentions, and Linear automations ("plan, build, review and test in steps, each with its own agent and budget"; budget values are undocumented).
- **Isolation:** a git worktree and branch per task, or a cloud Linux machine (4 vCPU, 8 GB, 3 tasks at once). There is no container or VM boundary on your own machine.
- **Asking:** the closest product to the `notify` Ask channel. Approvals (commands the permission mode doesn't cover) and questions (options to pick, or "Other") wait in a queue shown in amber. Pogon "pings you on your computer, your phone or in Slack", you answer with one key, and the agent "carries on". **No wait timeout is documented.** Each task has an owner who gets its approvals; "only a task's owner or an admin can allow something for the rest of a task".
- **Permission modes:** "Ask first", "Accept edits" (default), "Plan first", "Allow everything", and since v0.1.33 "Auto review": "The agent's own reviewer approves what fits the task and refuses what looks risky, and anything it can't decide still comes to your queue." This is an Intent-check-style filter applied to permissions.
- **Caps:** a cloud run "stops after two hours, and its branch keeps the work so far". The cloud machine sleeps after 10 idle minutes. Usage-limit pauses resume "a minute after the limit resets" (Claude only). Turn and token caps are undocumented.
- **Verification:** there is no Gate of its own. GitHub checks run on the PR, and since v0.1.33 the agent fixes failing checks, one round per push. "after three rounds in a row the task comes back to you with the reason." Each PR has a "Proof" section. Headless Chrome is available per task so the agent can click through the app (changelog, summarized).
- **Delivery:** **the harness pushes and opens the PR**: "Pogon pushes the task's branch … and opens a draft pull request for each repo that changed." It "never pushes to your default branch and never force-pushes." It never merges. "Done" means every PR is merged or closed.
- **State:** follow-ups resume "the same session in the same worktree". App updates restart running local tasks. Persistence of waiting approvals across restarts is undocumented.
- **License and cost:** the runner is Apache-2.0 and public since v0.1.31; "the app, queue and cloud machines stay closed source". First release was around 2026-11-11 (from a changelog summary, unverified); v0.1.33 came on 2026-11-30. Free for local use; Pro $19/month and Team $89/month per workspace, no seat fees, "We never charge for tokens."

### Mastra Factory

Added 2026-12-05. Prefix MF = `https://github.com/mastra-ai/mastra/blob/6396523741a9f94644b4fc999d6cd0e863497e0d/mastracode/factory/`. Docs: [walkthrough](https://factory.mastra.ai/), [work and approvals](https://factory.mastra.ai/using/work-and-approvals), [boards and rules](https://factory.mastra.ai/configure/boards-and-rules), [sandboxes](https://factory.mastra.ai/configure/sandboxes), [reviews](https://factory.mastra.ai/using/reviews), [previews](https://factory.mastra.ai/using/previews).

- **What it is:** a Factory Server (UI and API) that you keep "separate from the repository you want agents to change". It runs on the Mastra platform by default, or self-hosted with `--no-platform`. It needs PostgreSQL with pgvector ([template README](https://github.com/mastra-ai/template-factory/blob/9acbccfbba09e82f41d97bc7a82aa2aa2e971cf1/README.md)).
- **Intake:** GitHub issues and PRs, Linear, Jira and Slack (same README). PRs get their own card in Review ([work and approvals](https://factory.mastra.ai/using/work-and-approvals)).
- **Stages:** the default Work board is Intake → Planning → Building → Review → Done, plus Canceled. "Never straight to Building: a plan comes first." Planning and Building share one session (MF`src/boards/work.ts#L32-L103`). Older projects keep a Triage phase (MF`src/boards/work-seeds.ts`).
- **Plan approval, enforced in code:** Planning's exit tool is `submit_plan` with `autoApprove: false`, and the card stays in Planning until it comes back approved (MF`src/boards/work.ts#L54`, MF`src/boards/phase-automation.ts#L12-L25`). "Plans always wait for a person" on the installed board ([work and approvals](https://factory.mastra.ai/using/work-and-approvals)).
- **Auto-start and auto-approve:** per phase. "Start automatically" (narrowed by "Start only when") and, on custom boards, "Approve on its own" (narrowed by "Approve only when") ([boards and rules](https://factory.mastra.ai/configure/boards-and-rules), MF`src/boards/phase-automation.ts#L30-L52`). The installed board "never starts a run on its own". The default GitHub rules allow an automatic run only for issues "created after Factory by a user with write or admin access" ([work and approvals](https://factory.mastra.ai/using/work-and-approvals)). Defaults for custom boards are undocumented.
- **How an agent asks:** the build skill says "Only ask a person something you cannot answer from the repository, its history or the plan, and only with `ask_user`; that parks the run until they answer" (MF`factory-skills/factory-build/SKILL.md#L17`). `ask_user` calls `suspend()`, which "persist[s] run state"; the host resumes with the answer ([ask-user-tool](https://github.com/mastra-ai/mastra/blob/6396523741a9f94644b4fc999d6cd0e863497e0d/docs/src/content/en/reference/tools/ask-user-tool.mdx)). Waiting items show under **Needs attention** as "Agent is waiting for an answer" or "Plan waiting for review" (MF`src/routes/attention-parked.ts#L38-L40`). People answer in the UI, or in the Slack thread, where "subsequent messages in the subscribed thread continue that session" ([sessions](https://factory.mastra.ai/using/sessions)). **No wait timeout is documented.** That list is "read live from the registry" (MF`src/routes/attention-parked.ts#L1`); whether a parked question survives a server restart is undocumented.
- **Sandbox:** one per session. Providers are the Mastra platform, local (no VM isolation), E2B, or any Mastra sandbox provider. It pauses after an idle timeout (default 5 min, range 1-1440) and "resumes with the same files and installed dependencies". Recreating it loses "Anything not committed and pushed". Defaults are 2 vCPU and 1 GB. Network and egress rules are undocumented ([sandboxes](https://factory.mastra.ai/configure/sandboxes)).
- **Verification:**
  - Building runs as a *goal*: the builder keeps going until a judge says it's done, at most 20 runs (MF`src/boards/work.ts#L65`). The objective requires that the plan's tests, typecheck and lint "were run on the final head and passed". But "The goal judge sees only this text and the latest messages" (MF`src/boards/work.ts#L16-L28`). So the judge reads the builder's claim, not the test output. By our Gate definition, that doesn't count.
  - "An optional run limit makes the goal pause for a person" ([boards and rules](https://factory.mastra.ai/configure/boards-and-rules)).
  - Review is a separate session, "the independent reviewer, in its own review seat on the pull request's branch" (MF`src/boards/work.ts#L80-L81`). GitHub won't let an app review its own PR, so the verdict is posted as a comment, read from its first line (MF`src/review-verdict.ts#L28-L42`).
  - An optional self-review phase blocks the PR: until self-review approves, the change request is blocked, and it "must open at" the head SHA that was approved (MF`src/session/self-review-gate.ts#L30-L58`). It is not on the default board.
  - Previews: the agent starts the app in the sandbox and shares a link. That's for people to look at, not an automatic check ([previews](https://factory.mastra.ai/using/previews)).
- **Delivery:** the agent opens the PR with the `source_control_create_change_request` tool (MF`factory-skills/factory-build/SKILL.md#L58`). People merge: "Make the merge decision through your repository's normal human review process" ([reviews](https://factory.mastra.ai/using/reviews)). A merge moves the card to Done; "Factory doesn't reassess the task after merge" ([walkthrough](https://factory.mastra.ai/)).
- **Caps:** the 20-run goal limit and sandbox sizes. No budget, token or concurrency caps are documented.
- **License:** the whole product, not just the template. `@mastra/factory` is `Apache-2.0` ([package.json](https://github.com/mastra-ai/mastra/blob/6396523741a9f94644b4fc999d6cd0e863497e0d/mastracode/factory/package.json)), and the monorepo is Apache-2.0 except `ee/` folders ([LICENSE.md](https://github.com/mastra-ai/mastra/blob/main/LICENSE.md)). Factory is not under `ee/`.
- **Version and activity:** npm `latest` is 0.32.0 (2026-12-02), `alpha` 0.33.0-alpha.5 (2026-12-04), first published 2026-07-22 (`registry.npmjs.org/@mastra/factory`). Not 1.0.
- **Pricing:** Factory has no price of its own. Mastra platform plans are $0, $25 and $250 per workspace per month, plus compute over the allowance at $0.25 per vCPU-hour and $0.25 per GB-hour ([pricing](https://mastra.ai/pricing)). Self-hosting is free apart from your own infrastructure and models.
- **Vendor claims, unverified:** the +78% merged PRs and 76-minute kickoff-to-PR figures come only from the Daytona piece (secondary).

### Warp Factories

Added 2026-12-05. Docs: [overview](https://docs.warp.dev/factories), [how factories work](https://docs.warp.dev/factories/how-factories-work/), [blueprints](https://docs.warp.dev/factories/blueprints/), [workers](https://docs.warp.dev/factories/factory-agents), [factory as code](https://docs.warp.dev/factories/factory-as-code/), [self-hosting](https://docs.warp.dev/factories/self-hosting/), [billing](https://docs.warp.dev/factories/managing-plans-and-billing/). The file format behind it is now published as the [Open Factory Spec](2026-12-open-factory-spec.md) (2026-12-09).

- **The foreman:** one agent per factory that "coordinates the top-level workflow". It hands each stage to a worker, "relays a worker's questions to you and sends your answers back", and returns the PR with evidence. Its handle is the factory's alias, so `@payments` reaches it in Slack and Linear ([workers](https://docs.warp.dev/factories/factory-agents)). It "communicates through the tool where work started" ([how factories work](https://docs.warp.dev/factories/how-factories-work/)).
- **Definition as code:** a `factory.yaml` in your repo holds repositories, secrets, MCP servers, integrations, worker defaults (model, or a `claude`, `codex` or other harness) and the blueprint ([factory as code](https://docs.warp.dev/factories/factory-as-code/)). A definition in your own repo needs the Scale plan ([billing](https://docs.warp.dev/factories/managing-plans-and-billing/)).
- **Intake:** Slack, Teams, GitHub, GitLab, Azure DevOps, Linear, Jira, automations (events and schedules), direct runs and the Factory MCP ([overview](https://docs.warp.dev/factories), [how factories work](https://docs.warp.dev/factories/how-factories-work/)).
- **Stages:** blueprints of stages, workers, transitions and gates. The example is triage, then planning, a human plan review, implementation, independent review, and human PR review ([blueprints](https://docs.warp.dev/factories/blueprints/)).
- **Asking and gates:**
  - "the foreman asks instead of guessing". Answers go "in the original conversation with the foreman" ([how factories work](https://docs.warp.dev/factories/how-factories-work/)). Waiting items appear under "Waiting on you" on Home (same page).
  - A gate "Pauses a stage for a person's answer"; "An unanswered question keeps the stage open" ([blueprints](https://docs.warp.dev/factories/blueprints/)). In YAML a gate is a `prompt` and `outputs`, with an optional `when` ([factory as code](https://docs.warp.dev/factories/factory-as-code/)).
  - **Gates and routing are prose judged by an agent.** `when` "is a prose condition, not a structured expression" ([factory as code](https://docs.warp.dev/factories/factory-as-code/)). "The worker driving a workflow" picks the first matching transition. With no match, "the worker asks for the missing decision instead of silently finishing". Gates "do not enforce repository permissions" ([blueprints](https://docs.warp.dev/factories/blueprints/)). So the plan gate holds only as far as the foreman follows its instructions.
  - **No wait timeout is documented.** Whether the run or sandbox stays alive while a gate waits is also undocumented. The only timeout is a worker's `idleTimeoutMinutes`, 1-60, default 10 ([factory as code](https://docs.warp.dev/factories/factory-as-code/)).
- **Verification:** implementation "adds tests, runs repository checks, and captures visual evidence" when Computer Use is available. The default lifecycle worker "Reviews its own change unless you assign a separate reviewer". The review worker "doesn't approve or merge" ([workers](https://docs.warp.dev/factories/factory-agents)), and "Review-stage verdicts are advisory" ([how factories work](https://docs.warp.dev/factories/how-factories-work/)). Scorers grade completed conversations at a `samplingRate` that defaults to 10% ([factory as code](https://docs.warp.dev/factories/factory-as-code/)). The marketing page says "every run is scored" ([factories](https://www.warp.dev/factories)); the docs say otherwise.
- **Delivery:** the planning worker writes a spec "in a draft PR", and implementation builds on that branch and PR. Workers never merge; the foreman "waits for your team to merge" and marks the item complete on a merge notification ([workers](https://docs.warp.dev/factories/factory-agents)). "Workflow policy does not grant merge access; repository permissions and branch protection control approval and merging" ([overview](https://docs.warp.dev/factories)).
- **Sandbox:** each worker run is "an ordinary cloud agent run", Warp-hosted by default ([overview](https://docs.warp.dev/factories)). Self-hosting is Enterprise-only, with Docker, Kubernetes or a "Direct" backend on the host. "Warp hosts the control plane", and transcripts use Warp-managed storage by default ([self-hosting](https://docs.warp.dev/factories/self-hosting/)).
- **State:** a work item "keeps its identity from intake to handoff"; existing work keeps the blueprint it started with ([how factories work](https://docs.warp.dev/factories/how-factories-work/)). The marketing page lists "checkpoint pause/resume" and "durable execution" with no detail ([factories](https://www.warp.dev/factories)). Restart behaviour is undocumented.
- **Caps:** none documented besides the idle timeout. "Quotas and concurrency limits" appear only as a feature name ([factories](https://www.warp.dev/factories)).
- **Availability, license, cost:** launched 2026-08-18 in closed beta, "qualified orgs get $10k of factory use" ([launch post](https://warp.dev/blog/open-infrastructure-for-building-a-software-factory)). The page still says "request early access" ([factories](https://www.warp.dev/factories)). Closed source; the example definitions repo is MIT ([warp-factory-examples](https://github.com/warpdotdev/warp-factory-examples)). Start is $0/month plus $3.50 per agent hour; Scale is $250/month per team, with $150 of usage included, plus $3.00 per agent hour. Inference is billed at API rates and compute is passed through. Idle time between turns isn't counted ([pricing](https://www.warp.dev/pricing)).

### Claude Code cloud scheduled tasks and Anthropic harness posts

- **Scheduled tasks:**
  - Triggers are a schedule, an API call or GitHub events. Runs push to `claude/` branches ([scheduled tasks](https://code.claude.com/docs/en/routines)).
  - A run "stops and waits for an answer" on an ask rule or after repeated blocks (same page). The wait is in the session, with no timeout given.
- **Nov 2025 post:** describes an initializer, then one feature per session against a JSON feature list ([post](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)).
- **Mar 2026 post:** a separate evaluator, because self-grading "reliably skew[s] positive". Sprint contracts are agreed before code, with hard thresholds ([post](https://www.anthropic.com/engineering/harness-design-long-running-apps)).
- **Apr 2026 post:** keeps the session event log outside the harness, so `wake(sessionId)` resumes after a crash ([Managed Agents](https://www.anthropic.com/engineering/managed-agents)).

## 4. Ideas worth stealing for lightsout

Ranked by value for a ticket-sized Task. Sizes are rough: small is under about 150 lines of add-on code, medium is 150-500 lines.

1. **Park and release through the ticket (from Sortie).**
   - How it works: the agent ends a Run with a structured `blocked` status and one batched question. The add-on posts the question as a ticket comment, adds a `needs-human` label and saves a park record (question, branch SHA, session id).
   - A sweep releases the park when a human removes the label or replies. The next Run gets the reply in its prompt and uses `resumeSession`.
   - Fills: the `ticket` Ask channel, pause and resume. Size: medium. Sandcastle already provides session resume, and structured output on one-shot `run()` only (not on `sandbox.run()`). Add a park timeout, which Sortie lacks: remind, escalate, then expire as blocked (section 6, question 4).
2. **A Gate run by the harness that blocks Delivery (from Aider's test loop and agent-pipeline's CI gate, fixing Sortie's degrade-not-fail).**
   - How it works: after the agent signals completion, run the project's checks with `sandbox.exec()`. Better, check out the committed branch in a fresh sandbox so the agent cannot change what is checked. Feed failures back for at most N rounds. If it still fails, deliver as "not ready" or park.
   - Fills: the Gate. Size: small.
3. **Delivery done by the harness, not the agent (from agent-pipeline and SWE-agent's `open_pr`).**
   - How it works: the agent gets no `gh` and no push. The add-on pushes `result.branch` and opens a draft PR. The PR body has the Assumption list, the Gate results and the ticket key. Skip it when there are no commits, or when the ticket is closed or already has a PR.
   - Fills: PR delivery and the Assumption log. Size: small.
4. **Turn every runtime question into a clean "needs input" exit (from Sortie ADR-0025 and Symphony's `turn_input_required`).**
   - How it works: in an unattended Run, deny `AskUserQuestion` and permission prompts in one place, and end the Run as needs-input instead of waiting for the idle timeout. Then park it through idea 1. Sortie only releases the claim here and adds no label. Also park after 3 Runs in a row with no commits (Sortie's `max_consecutive_absences`).
   - Fills: the safety net under pause and resume, and the `none` channel's record. Size: small.
5. **A readiness score before any code is read (from Devin's confidence scores and bulk scoring).**
   - How it works: one cheap structured-output call rates the ticket green, yellow or red. Yellow returns specific questions, and those go through idea 1. Scoring a whole backlog without starting Runs is a useful batch mode.
   - Fills: the Readiness check. Size: small.
6. **A separate plan or intent gate (from Jules' Planning Critic, Factory Spec Mode and Devin).**
   - How it works: a second agent reviews the explored plan and decides, for each open point, whether to ask or to assume. Do not copy auto-approval on a timer (Jules) or after 30 s (Devin) as the default.
   - Fills: the Intent check. Size: medium. The `sequential-reviewer` template is a starting shape.
7. **A capped CI feedback loop after Delivery (from Cyrus' `GitHubCiRouter`, agent-pipeline's fix loop and Jules' CI Fixer).**
   - How it works: route CI failures back into a new Run, with at most 3 attempts. Keep a journal so a restart does not repeat attempts. agent-pipeline's late "assume the approach is wrong" round is worth copying.
   - Fills: the Gate, after Delivery. Size: medium.
8. **Budgets across Runs and a circuit breaker (from Sortie and frankbria).**
   - How it works: cap USD per Task and per day across all Runs, not just per invocation. Open a breaker after repeated identical errors.
   - Fills: caps. Size: small.
9. **Jira intake with transitions matched by status name (from Sortie).**
   - How it works: read `ready-for-agent` issues. Move status by finding the transition whose target name matches, since transition ids differ between projects.
   - Fills: Jira intake. Size: medium.
10. **Only trusted people can start a Task (from Copilot, codex-action and agent-pipeline's environment approval).**
    - How it works: start only from issues opened or labelled by users with write access. Keep tracker tokens in the add-on, never in the sandbox.
    - Fills: none of the listed gaps directly; it is a safety control for intake. Size: small.
    - Mastra Factory's default rule is the same idea: an automatic run only for issues "created after Factory by a user with write or admin access" ([work and approvals](https://factory.mastra.ai/using/work-and-approvals)).
11. **Bind the Gate verdict to a commit SHA, and deliver only that SHA (from the OpenHands watchdog and Mastra's self-review gate).**
    - How it works: record the Gate result against the exact SHA it checked. Push and open the PR only for that SHA. If the branch moves (a fix round, a rebase), the old verdict is void and the Gate runs again. When pushing, check the remote head is still the expected SHA, as the watchdog does with `update-branch` and `merge` ([worker.py#L43-L79](https://github.com/OpenHands/extensions/blob/133cb242f74f61bc1c631aa8f251a2f9d5cc0836/skills/github-delivery-watchdog/scripts/worker.py#L43-L79)). Mastra refuses a PR that doesn't open at the head self-review approved ([self-review-gate.ts](https://github.com/mastra-ai/mastra/blob/6396523741a9f94644b4fc999d6cd0e863497e0d/mastracode/factory/src/session/self-review-gate.ts#L30-L58)).
    - Also from the watchdog: fail closed. Missing, pending or unreadable evidence never counts as a pass.
    - Fills: the Gate and Delivery. Size: small, on top of ideas 2 and 3.
12. **Push the branch before parking (from Mastra's sandbox docs).**
    - How it works: before a Run ends as needs-input, commit and push the work branch and put the SHA in the park record. Mastra warns that recreating a sandbox loses "Anything not committed and pushed" ([sandboxes](https://factory.mastra.ai/configure/sandboxes)). Then the sandbox can be thrown away during a long wait, and the next Run starts from the pushed SHA.
    - Fills: pause and resume. Size: small; it is a step in idea 1.

Not worth stealing now:

- **Auto-merge** (agent-pipeline, the OpenHands watchdog): it contradicts "an agent's approval never counts". The watchdog's checks are worth copying (idea 11), but not the merge itself.
- **Prose gates or a judge reading the agent's messages** (Warp's foreman, Mastra's goal judge): an LLM decides whether a gate passed. Keep the Gate in code, run by the harness.
- **Holding a process open while waiting** (Cyrus, Vibe Kanban, scheduled tasks): the question dies on restart, and the sandbox stays up.
- **Suppressing questions** (frankbria, Symphony's sample prompt): it is assuming without a record.

## 5. Shortcomings and who fixes them

| Shortcoming | Tool | Who fixes it |
|---|---|---|
| A blocked issue lives only in memory and has no answer path | Symphony | Sortie: durable park in SQLite, release on a human gesture, reply fed into the next Run |
| Pending question held in memory; process blocks; no timeout; lost on restart | Cyrus, Vibe Kanban | OpenHands SDK: question rebuilt from the event log. Sortie: the Run exits and the park is durable. Vibe Kanban does have a 10-hour approval timeout |
| Park has no timeout | Sortie, Mastra Factory, Warp Factories | Devin: 14-day sleep window. Vibe Kanban: 10-hour approval timeout. GitHub Environments: 30 days, then cancelled. Temporal's approval pattern: timeout, escalate, wait again, then reject (section 6, question 4) |
| Asking does not really block (auto-proceed after 30 s, plan auto-approval on a timer, or no user to ask) | Devin, Jules, Copilot cloud agent | Sortie and Linear `awaitingInput`: wait until a human acts |
| Verification failure still hands off | Sortie | Aider: harness-run tests with reflection. agent-pipeline: CI and a reviewer verdict gate the merge |
| Same model judges its own success | OpenHands resolver, Ralph loops, Symphony | Anthropic: separate skeptical evaluator. agent-pipeline: separate reviewer run with a schema. Devin Review. Copilot: the requester's approval does not count |
| Every follow-up starts fresh; no PR | claude-code-action | Cyrus: resumes the Claude session. agent-pipeline and SWE-agent: harness opens the PR |
| New session per comment; 59-minute cap | Copilot cloud agent | Devin: sleep and wake in the same session. Cyrus: `--resume` |
| Agent opens the PR, so delivery depends on the agent | Sortie, Symphony, Cyrus, Robin, Factory | agent-pipeline and SWE-agent: the harness does git and the PR |
| Auto-merge with no human | agent-pipeline, OpenHands Software Factory watchdog | Copilot: cannot approve or merge its own PR. Mastra and Warp: people merge |
| "Done" or a gate is decided by an LLM: a judge that reads the agent's own messages, prose gate conditions, or advisory review verdicts | Mastra Factory (goal judge), Warp Factories (foreman), OpenHands recipe (originally, the reviewer agent posted the acceptance statuses) | OpenHands watchdog: deterministic, SHA-pinned, fails closed. Mastra's `submit_plan` exit tool: the plan gate is enforced in code. agent-pipeline: CI gates the merge |
| Cloud agent runs every command with no approval and open internet by default | Grok Build Cloud Agents | Codex: network off in the agent phase. Copilot: firewall. Grok Build's own allowlist mode |
| No container sandbox | Sortie, Symphony, Cyrus, Vibe Kanban, Ralph (default) | Sandcastle's sandbox providers. Codex: network off by default. Copilot: firewall |
| No budget cap; unbounded retries | Symphony, Cyrus | Sortie: USD per run and per period. SWE-agent: cost per instance. Devin: budget puts sessions to sleep |
| No Jira | Sandcastle, Cyrus | Sortie, Symphony Elixir, Devin, Copilot, Factory |
| No Assumption log | All tools | Nobody. Closest: Symphony's workpad comment and Sortie's status statement |
| No Readiness check | Sandcastle, Sortie, Cyrus, Symphony | Devin's confidence score. Symphony and Sortie have only preflight checks on config and credentials |

## 6. Open questions — resolved (2026-12-05)

S is the Sortie prefix from section 3. Sources were re-read on 2026-12-05.

- **Can Sortie drive an arbitrary command or script as its agent?**
  - Not a plain script. `agent.command` can launch any program for the subprocess kinds, but Sortie then talks to it in that kind's wire format (S`docs/workflow-reference.md#L525-L526`).
  - The open route is `agent-client-protocol`: one generic kind, where "the agent is identified by the command that launches it" (S`docs/decisions/0029-adopt-agent-client-protocol-as-a-generic-agent-transport.md#L48-L52`). A wrapper that speaks the Agent Client Protocol over stdio, or that passes through Claude Code's `stream-json`, would work. Anything else needs a new Go adapter package (S`docs/agent-adapter-howto.md#L5-L9`).
  - So Sortie in front of Sandcastle means writing an Agent Client Protocol shim around a Sandcastle run. Nothing in Sortie's docs describes one.
  - **Runtime question vs `blocked`:** a runtime question only releases the claim. It schedules no retry, records no park and adds no label (S`docs/decisions/0025-refuse-agent-requests-only-a-human-could-answer.md#L65`, S`internal/orchestrator/exit.go#L1539-L1543`). The ADR says "the failure model also offers no parked or awaiting-input state for this case" (same ADR, `#L89`). The run is recorded as `needs_person` (S`internal/orchestrator/run_outcome.go#L35-L37`). Reading the code, nothing then holds the issue, so a still-active issue can be picked up on a later poll; the docs state this only for an unparked `needs-human-review` exit (S`docs/architecture/26-agent-authored-workspace-files.md#L14`).
- **Resume after a long pause: `resumeSession` or a fresh Run with a handoff note?**
  - Sandcastle: `resumeSession` checks that the session file exists on the host and copies it into a new sandbox with `cwd` rewritten. Only iteration 1 resumes, and it cannot be combined with `maxIterations > 1`. The page gives no staleness or age caveat ([agent-sessions.md](https://github.com/mattpocock/sandcastle/blob/8e75d9a9cb268a349534817d18e02b2b546ed436/docs/guide/agent-sessions.md)).
  - Agent SDK: sessions "persist the **conversation**, not the filesystem". For other hosts it lists "Don't rely on session resume" and calls passing results into a fresh session "often more robust than shipping transcript files around" ([sessions](https://code.claude.com/docs/en/agent-sdk/sessions)).
  - Claude Code: transcripts are kept for 30 days by default (`cleanupPeriodDays`). A resumed compacted session continues from the last compaction summary. Launch flags such as `--mcp-config`, `--allowedTools` and `--settings` are not restored and must be passed again ([sessions](https://code.claude.com/docs/en/sessions)).
  - Cost: the prompt cache lives 5 minutes, or 1 hour on a subscription. After a long break, a resume re-reads the whole history uncached, and `/compact` "costs the most when you resume an old session". A Claude Code upgrade also changes the system prompt ([prompt caching](https://code.claude.com/docs/en/prompt-caching)).
  - LangGraph gives the same warning for its own pauses: "After a long interrupt, re-read external state ... before the mutating side effect" ([interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)).
  - Sortie resumes the parked run's session when it can and starts fresh otherwise. Either way the first prompt carries the `.park` context (S`docs/architecture/19-failure-model-and-recovery-strategy.md#L91`).
  - **Recommendation:** default to a fresh Run seeded with a handoff note: the question, the reply, the branch SHA, the Assumption log and a short summary. Resume with `resumeSession` only when the pause is short (within the cache lifetime, or about a day), the session file still exists, and the branch head is unchanged. Always put the handoff note in the prompt too, as Sortie does. Reasons: Anthropic's own docs call the fresh-session route more robust; the transcript does not know the code has changed; old sessions cost a full uncached re-read; and transcripts can be swept after 30 days.
- **Gate placement: agent's sandbox or a fresh checkout?**
  - In the agent's own workspace: Sortie runs `verification_commands` with the workspace as the working directory (S`docs/architecture/09-workspace-management-and-safety.md#L215`). Aider runs `--test-cmd` in the same working tree. Cyrus' Stop hook runs in the worktree. Sandcastle suggests `sandbox.exec()` in the warm sandbox. In Anthropic's Nov 2025 post the coding agent tests its own work ([post](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)).
  - In a fresh checkout: only forge CI after push. agent-pipeline's CI, Cyrus' CI router, Copilot's workflows and Sortie's CI reaction all run on the pushed branch, after Delivery has started.
  - Separate context, environment not stated: the Mar 2026 evaluator "used the Playwright MCP to click through the running application", but the post does not say where that app ran ([post](https://www.anthropic.com/engineering/harness-design-long-running-apps)). Managed Agents outcomes run a grader in "a separate context window", with `max_iterations` 3 by default and 20 at most. The docs do not say whether it shares the agent's container ([define outcomes](https://platform.claude.com/docs/en/managed-agents/define-outcomes)).
  - **Answer:** no surveyed tool runs a pre-Delivery Gate in a fresh checkout. Keep idea 2 as written: fast checks in the warm sandbox as the feedback loop, then the Gate proper in a fresh sandbox from the committed SHA, so the agent cannot change what is checked.
- **Park timeout policy:**
  - Temporal's approval pattern: on timeout the workflow "follows the timeout path, which typically results in rejection or escalation". Its escalation variant notifies a manager, waits another 24 hours, then auto-rejects. It lists "No timeout" and "No escalation path" as pitfalls ([approval pattern](https://docs.temporal.io/design-patterns/approval)).
  - Durable Task (Azure): notify, then race a durable timer against the person's event. "If the timer fires first, the orchestrator handles the timeout (for example, by rejecting the request)" ([human interaction](https://learn.microsoft.com/en-us/azure/durable-task/common/durable-task-human-interaction)).
  - Inngest: `step.waitForEvent` takes a `timeout` and returns `Promise<null | EventPayload>`. The page does not say in words that a timeout returns `null` ([reference](https://www.inngest.com/docs/reference/functions/step-wait-for-event)).
  - LangGraph: the graph "waits indefinitely until you resume execution". No timeout, reminder or escalation ([interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)).
  - OpenAI Agents SDK: no timeout either. `RunState` is "designed to be durable"; "If approvals may sit for a while, store a version marker for your agent definitions or SDK alongside the serialized state" ([human-in-the-loop](https://openai.github.io/openai-agents-python/human_in_the_loop/)).
  - GitHub Environments: a run "may wait for up to 30 days on environment approvals", and a limit reached is cancelled unless stated otherwise ([limits](https://docs.github.com/en/actions/reference/limits)).
  - No source defines a reminder step. Escalation and reject-on-timeout are the documented defaults. None of them assumes on timeout.
  - **Policy for lightsout:** remind on the ticket after T1, escalate to a named owner after T2, then expire the park as blocked and leave the Task undelivered. Never assume on timeout by default; that would be an Assumption nobody chose. Store a version marker with the park, as the OpenAI SDK advises.
- **Undocumented items, re-checked:**
  - Jules auto-approve timer: still undocumented. The page says only that it "is set on a timer" ([review-plan](https://jules.google/docs/review-plan/)). Moot after 2026-12-31.
  - Copilot cloud agent: resolved. It does not ask and wait (see its section).
  - Codex cloud: still undocumented. The cloud page covers only follow-ups "in the same chat" after a task ([cloud](https://learn.chatgpt.com/docs/cloud.md)).
  - Grok Build: still undocumented. The page covers follow-ups and taking over the agent's desktop, then releasing it "back to the agent for it to keep working" ([cloud agent](https://docs.grok.com/build/agents-window/cloud-agent.md)). Re-checked 2026-12-05: it never asks before a command, since Cloud Agents "auto-runs all terminal commands" ([security and network](https://docs.grok.com/build/agents-window/cloud-agent/security-network)). Whether it can ask a question and pause is still undocumented. The rebrand is confirmed (see its section).
  - Linear coding sessions: still undocumented. `linear.app/docs/coding-sessions` still returns 404. A search snippet says Linear notifies you when the agent needs input (secondary). The launch post does not say ([post](https://linear.app/now/coding-sessions-for-linear-agent)).
  - Linear `stale` and `awaitingInput`: partly resolved. No `awaitingInput` timeout is documented. The schema says entering `stale` clears the plan and an update reactivates it, but not what triggers it (see the Linear section).
  - Devin draft PRs: still undocumented. No setting or default for draft PRs was found. Devin Review can convert a PR to draft ([Devin Review](https://docs.devin.ai/work-with-devin/devin-review)), and one guide says "Return to draft PRs waiting for review" without saying Devin opens drafts ([when to use Devin](https://docs.devin.ai/essential-guidelines/when-to-use-devin)).
  - GitHub Environment approval timeout: resolved. Up to 30 days, then cancelled by the default limit rule ([limits](https://docs.github.com/en/actions/reference/limits)). The environments page documents only the wait timer, up to 43,200 minutes ([environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)).
- **Still open:**
  - The Jules timer, ask and pause in Codex cloud, Grok Build and Linear coding sessions, what triggers Linear `stale`, and Devin's draft-PR behaviour.
  - Whether a parked Mastra `ask_user` question, or a waiting Warp gate, survives a server restart, and whether either keeps a sandbox alive while waiting.
  - What, if anything, still posts the OpenHands `software-factory/tests` and `software-factory/review` statuses now that the reviewer prompt forbids it.
  - Whether a still-active Sortie issue is re-dispatched after a runtime question. The code suggests yes; no doc says so for this case.
  - Where the Anthropic evaluator and the Managed Agents grader run.
  - Not verified first-hand: the old Open SWE planner with `interrupt()` and Daytona, and Copilot's AI-credit prices (search snippets only).
