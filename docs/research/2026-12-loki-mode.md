# Loki Mode (asklokesh/loki-mode)

Source: <https://github.com/asklokesh/loki-mode>, read on 2026-12-05 at commit `d4de271` (tag [v11.200.0](https://github.com/asklokesh/loki-mode/releases/tag/v11.200.0)). Every code link below is pinned to that commit. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md). Nothing was installed or run: every claim comes from reading files with `gh api`. "Enforced" means code acts on it. "Prompted" means the agent is asked and nothing checks.

The repo has two engines. The default is the "Loki 10" engine in TypeScript (`loki-ts/src/engine10/`). The older Bash loop (`autonomy/run.sh`) plus the `SKILL.md` prompt pack runs only with `--engine legacy` ([ARCHITECTURE.md#L131-L134](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/ARCHITECTURE.md#L131-L134), [KNOWN-ISSUES.md#L7](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/KNOWN-ISSUES.md#L7)). This note covers the default engine. It mentions the legacy pack only where it differs.

## 1. Summary

- **Shape:** a local CLI factory. A task, PRD or issue goes through fixed code stages: intake → plan ‖ wall → implement → verify (+ at most 2 fix rounds) → commit → seal → pr ([machine.ts#L18-L20](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/machine.ts#L18-L20), [types.ts#L86](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/types.ts#L86)). Each run ends in one named outcome and a signed receipt.
- **Strongest part: the Gate.** A separate session writes acceptance tests ("the Wall") from the task alone, without seeing the code. The harness seals them by hash, holds some back, puts back any Wall file the implementer changed, runs the checks itself and works out the verdict from those facts.
- **Trust split ("Rule of Two"):** the worker process that runs the agent never gets a working GitHub token. Only the supervisor pushes and opens the PR. In the GitHub Actions workflow, the agent job has a read-only token and a separate job with no agent publishes.
- **Asking:** a BLOCKED run (verdict `SPEC_CONFLICT`) ends. `loki answer` resumes the same run id, skips the stages that already finished, and doesn't count the wait against the time cap. But the answer only comes in through the CLI, the local Control Plane or Slack. There is no answer by replying on a GitHub issue, and no timeout.
- **Weak parts:** no sandbox by default (the agent runs on the host with permissions bypassed, behind a regex guard). No default dollar or time cap. BUSL licence. One author, 1,369 releases in under a year, and the issue-to-PR workflow "has not yet been run on GitHub".

## 2. Dimensions

### Repo facts

| Item | Value |
|---|---|
| Description | "Autonomous software factory. Give it a GitHub issue, a spec or a one-line task; get back a pull request with a signed receipt anyone can re-check offline." ([repo](https://github.com/asklokesh/loki-mode)) |
| Licence | BUSL-1.1. GitHub reports `NOASSERTION`. It was MIT until 2026-03-19 and becomes Apache 2.0 on 2030-03-19 ([LICENSE#L1-L21](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/LICENSE#L1-L21), [LICENSE-CHANGE-NOTICE.md#L7](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/LICENSE-CHANGE-NOTICE.md#L7)) |
| Stars, forks | 1,129 stars, 207 forks (`gh api repos/asklokesh/loki-mode`, 2026-12-05) |
| Created, pushed | 2025-12-26, 2026-12-04 (same call) |
| Releases | 1,369. The oldest is v2.0.1 (2025-12-27); the newest is [v11.200.0](https://github.com/asklokesh/loki-mode/releases/tag/v11.200.0) (2026-12-04) |
| Commits | About 10,400, nearly all from one account ([contributors](https://github.com/asklokesh/loki-mode/graphs/contributors)) |

### Intake

- **Sources:** text, a PRD file, `owner/repo#N`, GitHub, GitLab or Jira issues, and `jira:KEY` or `linear:KEY` ([README.md#L44-L51](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L44-L51), [trackers.md](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/trackers.md)). There is also `@loki` in Slack ([slack.md#L17](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/slack.md#L17)) and a Sentry webhook ([README.md#L87](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L87)).
- **Always-on mode:** `loki issues watch owner/repo` polls for labelled issues every 300 s and runs one PR per issue in a checkout it owns ([issues_watch.ts#L1-L8](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/commands/issues_watch.ts#L1-L8)). Run unattended, "the label is the consent" ([issues_run.ts#L336](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/commands/issues_run.ts#L336)).
- **Who can trigger:** in the Actions workflow, a `/loki` comment must come from an owner, member or collaborator ([loki-issue-to-pr.yml#L64-L69](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/.github/workflows/loki-issue-to-pr.yml#L64-L69)). Slack rejects everyone when `LOKI_SLACK_ALLOWED_USERS` is unset ([slack.md#L25](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/slack.md#L25)). Jira and Linear comments are read only from listed account ids ([trackers.md](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/trackers.md)).
- **Readiness check (enforced, deterministic, no LLM):** intake scores the task text with regexes for TBD markers, open questions, hedges and vague words. The default threshold is 5 ([spec_ambiguity.ts#L5-L22](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/features/spec_ambiguity.ts#L5-L22)). With a terminal, the run stops and writes `intake-questions.md`. Headless, it carries on and records assumptions instead ([spec_ambiguity.ts#L308-L319](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/features/spec_ambiguity.ts#L308-L319)).
- **Triage:** `loki backlog` sorts issues into `implement`, `spec` or `human`. A `spec` issue gets a drafted spec and no run. A `human` issue (secrets, production, destructive) is never run headless. A direct `loki start` never stops because of triage ([GUIDE.md#L440-L446](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/v10/GUIDE.md#L440-L446)).

### Stages, workflow and Task states

- **Stages are code.** The stage order is a constant. Plan and Wall run in parallel. `pr` is removed from the worker's flow and runs in the supervisor ([machine.ts#L18-L29](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/machine.ts#L18-L29)).
- **Per-stage limits exist** (implement 480 s, verify 120 s and so on), but they only apply when the user sets a time limit ([types.ts#L5-L29](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/types.ts#L5-L29)).
- **Task states:** 8 run outcomes (VERIFIED, ALREADY_SATISFIED, PARTIAL, FAILED, BUDGET_STOP, BLOCKED, STALLED, CANCELLED), each with its own exit code. There are also 5 sealed receipt verdicts. The README admits these are "two vocabularies, not one" ([README.md#L59](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L59), [README.md#L73-L84](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L73-L84)).
- **Implement exit is classified by the harness** from the session's last line and exit code: `done`, `already_done`, `spec_conflict`, `killed`, `incomplete` or `error` ([implement.ts#L607-L620](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/implement.ts#L607-L620)).

### How it asks a human, pauses and resumes

- **What raises a question:**
  - The agent ends with `LOKI_SPEC_CONFLICT: <reason>`. This is prompted, and the prompt says to use it "only when a test in the repository contradicts the task" ([types.ts#L340-L342](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/types.ts#L340-L342)).
  - The plan stage finds the work is outside the repo ([plan.ts#L141](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/plan.ts#L141)).
  - Interactive intake finds the task ambiguous (above).
  - Once the marker appears, the harness enforces the result: no fix rounds, and the verdict is pinned at `SPEC_CONFLICT` ([machine.ts#L507](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/machine.ts#L507)).
- **Pause:** BLOCKED is a finished run that exits with code 4. No process waits. The state is the run's `events.jsonl` ([blocked_answer.ts#L31-L41](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/features/blocked_answer.ts#L31-L41)). A question card is built at that point, with numbered choices and an optional "Let Loki decide" ([implement.ts#L632](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/implement.ts#L632), [blocked_answer.ts#L67-L73](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/features/blocked_answer.ts#L67-L73)).
- **Where the question goes:**
  - The terminal and the local Control Plane answer box ([README.md#L137](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L137)).
  - The Slack thread ([slack_inbound.ts#L95](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/contrib/slack_inbound.ts#L95)).
  - A Jira or Linear comment plus an optional BLOCKED transition ([trackers.md#L38](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/trackers.md#L38)).
  - A draft PR titled `[NEEDS ANSWER]`, but only with an opt-in setting. By default the branch stays local ([commit_filter.ts#L222](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/e10ext/commit_filter.ts#L222), [pr.ts#L146-L153](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/pr.ts#L146-L153)).
- **Resume:** `loki answer <run-id> "<text>" | --choice n | --decide` re-enters the same run id. Finished stages are not re-run, and the answer joins the task text ([blocked_answer.ts#L1-L3](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/features/blocked_answer.ts#L1-L3)). Resume is refused when the branch or base commit is gone, the log is torn, or the provider or model changed. It is "never a timer" ([run_outputs.ts#L348-L375](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/run_outputs.ts#L348-L375)). A used answer file is renamed `*.used` so it can't resume twice ([blocked_answer.ts#L62-L65](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/features/blocked_answer.ts#L62-L65)).
- **Gaps in the ticket path:**
  - The GitHub Actions workflow shows no question and takes no reply. To retry, you remove the label and add it again ([loki-issue-to-pr.yml#L418](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/.github/workflows/loki-issue-to-pr.yml#L418)).
  - A Jira or Linear comment only steers a run that is still in flight ([trackers.md#L60](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/trackers.md#L60)), so a reply there doesn't resume a BLOCKED run.
  - Slack keeps the thread-to-run map in memory, so a restart of `loki slack serve` loses it ([slack_inbound.ts#L53](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/contrib/slack_inbound.ts#L53)).
- **Docs and code disagree.** The Slack doc says a thread reply "resumes the BLOCKED run under the same run id" ([slack.md#L18](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/slack.md#L18)). The code says the opposite: "engine10 has no in-place resume: BLOCKED is terminal", so a reply starts a new run with the answer appended ([slack_inbound.ts#L1-L4](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/contrib/slack_inbound.ts#L1-L4), [slack_inbound.ts#L125-L130](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/contrib/slack_inbound.ts#L125-L130)).
- **Timeout policy:** a BLOCKED run never expires. A live run that writes no event for 15 minutes raises one "stuck" alert ([slack.md#L39](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/slack.md#L39)). The optional intent confirmation works only at a terminal and continues after 60 s with no answer ([intent_card.ts#L93-L101](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/intent_card.ts#L93-L101)).
- **The legacy prompt pack is the opposite:** "You are an autonomous agent. You make decisions. You do not ask questions." This is prompted only ([SKILL.md#L10](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/SKILL.md#L10)).

### Sandbox and isolation

- **No container or VM by default.** Agent sessions run on the host, as the user, in the repo. The `--sandbox` flag belongs to the legacy engine and Loki 10 refuses it ([KNOWN-ISSUES.md#L7](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/KNOWN-ISSUES.md#L7)). A hardened Docker image exists for running Loki as a whole ([DOCKER.md#L416-L437](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/DOCKER.md#L416-L437)).
- **Permissions are bypassed by default.** Unless an operator writes a permissions policy, Claude runs with `--dangerously-skip-permissions` plus deny rules ([claude_flags.ts#L928-L936](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/providers/claude_flags.ts#L928-L936), [claude_permissions.js#L101-L114](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/src/policies/claude_permissions.js#L101-L114)).
- **Guards are patterns.** A PreToolUse Bash hook denies host control (docker, kill, sudo and others), nested shells and dangerous patterns ([host_guard.ts#L1-L10](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/runner/host_guard.ts#L1-L10), [host_guard.ts#L61-L62](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/runner/host_guard.ts#L61-L62)). The authors say it plainly: "A shell cannot be sandboxed by pattern ... the native sandbox is the boundary" ([claude_permissions.js#L43-L48](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/src/policies/claude_permissions.js#L43-L48)).
- **The native sandbox is off and seems unused by Loki 10.** `os_sandbox.py` (Seatbelt and bubblewrap) defaults to `off` ([os_sandbox.py#L12](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/autonomy/lib/os_sandbox.py#L12)). GitHub code search finds it only in `dashboard/build_supervisor.py` and `claude_permissions.js`, not in `loki-ts` (search, not exhaustive).
- **No network egress control in code.** The docs say so: "no runtime code restricts outbound hosts", so it must be done in Docker or Kubernetes ([network-security.md#L9-L11](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/network-security.md#L9-L11)).

### Trust boundaries

- **The worker holds no GitHub token (enforced).** The worker refuses to start if it can see a real token ([worker.ts#L22-L30](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/worker.ts#L22-L30)). Its environment gets dummy tokens, an empty `GH_CONFIG_DIR` and a reset git credential helper, so `gh` and git can't fall back to the keyring ([credential_env.ts#L1-L10](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/credential_env.ts#L1-L10)). It "does not touch SSH", so an SSH push key stays reachable ([credential_env.ts#L62](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/credential_env.ts#L62)).
- **The supervisor is the only writer of the event log.** It stamps sequence numbers and a hash, refuses tampering, and drops supervisor-only event types if the worker sends them ([supervisor.ts#L1](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/supervisor.ts#L1), [supervisor.ts#L44](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/supervisor.ts#L44), [events.ts#L1](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/events.ts#L1)).
- **In Actions, two jobs split the trust.** The agent job has `contents: read` and `issues: read`, and its only output is an artifact. The publish job holds the write token, runs no agent, and applies the patch as data ([loki-issue-to-pr.yml#L14-L21](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/.github/workflows/loki-issue-to-pr.yml#L14-L21), [loki-issue-to-pr.yml#L135](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/.github/workflows/loki-issue-to-pr.yml#L135)). It "has not yet been run on GitHub" ([loki-issue-to-pr.yml#L25](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/.github/workflows/loki-issue-to-pr.yml#L25)).
- **Locally, the split is only between processes.** The guide warns that nightly and backlog jobs "run the agent and a write token together, so label only issues you trust" ([GUIDE.md#L436](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/v10/GUIDE.md#L436)).
- **The run state under `.loki/` is reachable by the agent.** Edit and Write into `.loki/` are denied, but the code admits "the model can reach it (Bash ...)". So the harness keeps its own copy in memory and rewrites the file from that ([config_fence.ts#L99-L100](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/config_fence.ts#L99-L100)).
- **The PR policy check can likely be switched off by the agent** (inferred, not tested). The policy gate reads `<repo>/.loki/policies.json` and allows everything when no file exists ([run_outputs.ts#L630-L633](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/run_outputs.ts#L630-L633), [run_outputs.ts#L689-L690](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/run_outputs.ts#L689-L690)). An agent that deletes that file through Bash would turn the check off.

### Caps

- **No default dollar cap and no default time cap.** "There is no default spend cap", and the run "stops when it is done or makes no progress" ([README.md#L55](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L55), [types.ts#L22-L25](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/types.ts#L22-L25)).
- **A cap the user sets is enforced in the worker.** No new stage starts once priced cost reaches it, and the run ends BUDGET_STOP. Sessions with no price never count, and Loki warns that a provider with no cost reporting can't be capped ([budget_cap.ts#L1-L5](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/e10ext/budget_cap.ts#L1-L5), [budget_cap.ts#L117-L119](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/e10ext/budget_cap.ts#L117-L119)).
- **Stops built in (enforced):**
  - at most 2 fix rounds;
  - 2 rounds in a row with no progress;
  - 30 min of silence kills a session;
  - 60 min of looping with no change kills a session;
  - 30 min of worker silence ends the worker.
  Sources: [types.ts#L34-L54](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/types.ts#L34-L54), [types.ts#L86](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/types.ts#L86).
- **Waiting doesn't burn caps (enforced).** BLOCKED has exited, so nothing runs while it waits. On resume, the time cap counts only active time: a gap over 120 s before a `run.resumed` event is left out ([run_outputs.ts#L377-L380](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/run_outputs.ts#L377-L380)). A run that already hit its cap can't be resumed (same lines).

### Verification independent of the worker

- **Wall tests (enforced).**
  - A separate session writes `loki_wall_*` tests. Its working directory is a fresh temp dir holding only `task.md` and a repo map, so it "never sees the code".
  - The tests are sealed by sha256 before implement starts ([wall.ts#L1-L2](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/wall.ts#L1-L2)).
  - The implement prompt marks Wall files read-only (prompted). Afterwards the harness puts back any Wall file that changed (enforced) ([implement.ts#L1](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/implement.ts#L1), [implement.ts#L126](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/implement.ts#L126)).
- **Held-out tests (enforced, but not isolated).** 20% of Wall tests are held back by default and stored outside the repo. Fix rounds never see held-out output ([holdout.ts#L1-L34](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/holdout.ts#L1-L34)). The store is a predictable path under the OS temp dir. Without a sandbox, a session as the same user could read it. That is inferred, not tested.
- **Fail-to-pass (enforced):** for a declared behaviour change, a Wall test must fail on the old code and pass on the new, or the verdict stays PARTIAL ([README.md#L69](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L69)). "Only agent-authored tests" and "Wall green on base" are reasons that hold back the VERIFIED label ([hold_labels.ts#L20-L22](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/hold_labels.ts#L20-L22)).
- **Harness-run checks (enforced):** verify runs the impacted tests, the Wall and lint or typecheck on changed files. A missing tool is NOT PROVEN, never a pass ([verify.ts#L1-L2](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/verify.ts#L1-L2)).
- **Prove stage (enforced):** for issue runs, a fresh session that didn't write the change writes one script per ask in the issue. The harness runs them, and the exit codes decide ([prove.ts#L1-L4](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/prove.ts#L1-L4)).
- **Config fence (enforced):** implement and fix may not change test, build, lint or type config or lockfiles unless the task names them. Edit tools are denied, every touched fenced file is put back after the session, and a fence hit caps the verdict at PARTIAL ([config_fence.ts#L1-L3](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/config_fence.ts#L1-L3), [config_fence.ts#L167-L168](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/config_fence.ts#L167-L168)).
- **Reviewer (enforced, one-way):** an optional review by a second provider reads the diff read-only and can only lower the verdict ([xreview.ts#L1-L2](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/xreview.ts#L1-L2)).
- **Receipt:** signed with a local Ed25519 key. `loki verify` re-hashes it and checks it against the event log. The README itself says "signing proves who produced it, not that the code is bug-free" ([README.md#L62-L69](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L62-L69)). The key lives in `~/.loki/keys` ([seal.ts#L50](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/seal.ts#L50)), on the same host as an unsandboxed agent.

### Delivery

- **The harness opens the PR (enforced).** The PR stage runs in the supervisor. No LLM is involved, and no untrusted text is read there ([pr.ts#L1-L2](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/pr.ts#L1-L2)).
- **Draft or ready depends on the verdict (enforced):**
  - VERIFIED opens a ready PR.
  - PARTIAL opens a draft titled `[PARTIAL]`.
  - FAILED with a receipt opens a draft titled `[FAILED: <check>]`.
  - SPEC_CONFLICT keeps the branch local by default.
  - A secret match is never pushed.
  Sources: [supervisor.ts#L281-L282](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/supervisor.ts#L281-L282), [README.md#L61](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L61).
- **The PR body leads with the evidence:** what the issue asked, what changed, how it was tested and what is NOT PROVEN ([GUIDE.md#L345-L380](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/v10/GUIDE.md#L345-L380)). A choice Loki made for you gets a "Loki decided this for you" section ([pr.ts#L161-L168](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/pr.ts#L161-L168)).
- **A merge gate:** a `loki/receipt` commit status, green only when the run sealed VERIFIED. You can require it in a branch rule. Loki "never approves and never merges" ([GUIDE.md#L450-L452](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/v10/GUIDE.md#L450-L452)).
- **After delivery:** `loki address` and `issues watch` answer review threads, failing checks and conflicts. Each gets one run, and a change lands only with its own VERIFIED receipt ([GUIDE.md#L454](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/v10/GUIDE.md#L454)).

### State and resume across restarts

- **State lives in the repo.** It sits under `.loki/runs/<run-id>/` as an append-only `events.jsonl`, written only by the supervisor ([events.ts#L1](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/events.ts#L1)).
- **`loki start --resume` picks up an interrupted run.** It restarts at the resume point, skips finished stages and refuses on measured problems ([run_outputs.ts#L348-L380](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/run_outputs.ts#L348-L380)). A usage-limit stop ends as a stop you can resume ([machine.ts#L44-L47](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/machine.ts#L44-L47)).
- **Some service state is memory only:**
  - the Slack thread map ([slack_inbound.ts#L53](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/contrib/slack_inbound.ts#L53));
  - the watch loop's record of which PRs it already answered ([issues_watch.ts#L175](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/commands/issues_watch.ts#L175)).

### Agents and models

- **Two providers.** Claude Code (the CLI, or the Agent SDK when only an API key is set) and opencode. Codex, Cline, Aider and Gemini "were removed and exit 2" ([README.md#L128](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L128)). The repo description still lists Codex.
- **Model routes:** OpenRouter, Ollama, LM Studio, llama.cpp, vLLM or a custom endpoint via `LOKI_MODEL_ROUTE` (same lines).
- **Model tiers:** per-stage model tiers, with Sonnet as the default for implement ([README.md#L104](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/README.md#L104)).

### Licence, maturity and activity

- **Licence:** BUSL-1.1 permits internal and non-commercial use. A competing product needs a commercial licence. The definition of competing even names "architectural patterns" ([LICENSE-CHANGE-NOTICE.md](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/LICENSE-CHANGE-NOTICE.md)). We borrow ideas only, never code.
- **Activity:** very high churn from one author. 1,369 releases since 2025-12-27 works out to about 4 a day. A 2.4 MB CHANGELOG.
- **Testing:** tests run locally only; CI is for "distribution only" ([ARCHITECTURE.md#L324-L326](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/ARCHITECTURE.md#L324-L326)).
- **Missing design docs:** the code keeps citing `docs/v10/ENGINE.md` and `DECISIONS.md`, but neither exists in the tree at this commit.
- **Open issues include a reported command injection** ([#747](https://github.com/asklokesh/loki-mode/issues/747)).

### Enforced or only prompted

| Claimed control | Status |
|---|---|
| Stage order, fix-round cap, no-progress stop | Enforced ([machine.ts#L18](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/machine.ts#L18), [types.ts#L86](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/types.ts#L86)) |
| Worker has no GitHub token; supervisor alone opens the PR | Enforced, between processes. SSH is not covered ([worker.ts#L22](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/worker.ts#L22)) |
| Wall tests not edited by the implementer | Prompted, then enforced afterwards by putting the files back ([implement.ts#L1](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/implement.ts#L1)) |
| Wall author never sees the code | Enforced only through its working directory. No sandbox stops absolute paths ([wall.ts#L1](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/wall.ts#L1)) |
| Held-out tests hidden from the implementer | Kept outside the repo, but readable by the same user (inferred) |
| Verdict worked out from facts, not the agent's claim | Enforced ([hold_labels.ts](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/hold_labels.ts)) |
| Raising a spec conflict | Prompted (the agent's last line). The harness enforces what follows ([types.ts#L342](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/types.ts#L342)) |
| Agent says where an assumption mattered | Prompted ([spec_ambiguity.ts#L321-L326](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/features/spec_ambiguity.ts#L321-L326)) |
| Intake assumptions recorded on the receipt | Enforced ([seal.ts#L834](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/seal.ts#L834)) |
| Dangerous shell commands blocked | Regex guard, which the authors say is not a boundary ([claude_permissions.js#L45-L48](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/src/policies/claude_permissions.js#L45-L48)) |
| Autonomy policy (propose, execute, operate) | Enforced when the file exists. A missing file means allow, and the file sits where the agent can reach it |
| Network limits | Not in code. Left to infrastructure ([network-security.md#L9](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/docs/network-security.md#L9)) |

## 3. What it does that Sandcastle lacks

Sandcastle has the real sandboxes (bwrap, Seatbelt, Docker and others) that Loki lacks. Loki has nearly everything else on our list that Sandcastle leaves to the user:

- **A Gate:** blind Wall tests, held-out tests, fail-to-pass, a config fence and a verdict from facts. Sandcastle only offers `sandbox.exec()` as a building block.
- **Delivery opened by the harness:** draft or ready by verdict, with the evidence in the PR body and a `loki/receipt` status. Sandcastle commits to a branch and opens no PR.
- **A durable BLOCKED outcome** with same-run-id resume and an active-time cap.
- **A deterministic readiness score** and assumptions recorded on the receipt.
- **A named outcome set** with exit codes, which works as Task states.
- **Jira and Linear intake with writeback,** and Slack in both directions.
- **PR follow-up runs** (`loki address`) for review comments and failing checks.

## 4. Mapping to our gaps

| Gap | What Loki does | Verdict |
|---|---|---|
| `ticket` Ask channel | The run ends BLOCKED and the state is durable. The answer comes back through the CLI, the Control Plane or Slack. The question reaches Jira or Linear as a comment, but a reply there doesn't resume. The GitHub workflow has no question and no reply path | **Confirms** that "the Run exits, the park is durable" (as in Sortie). **Doesn't fill** the reply-on-ticket half |
| A Gate the agent cannot touch | Harness checks, blind Wall, files put back, config fence, single-writer log, verdict from facts | **Mostly fills** the logic. **Challenges** the setup: without a sandbox, the held-out store, `.loki/`, the signing key and the policy file are all within reach of a same-user agent. A Gate needs a boundary, not just a separate process |
| Assumption log | Headless intake writes `assumptions` to the receipt. A choice the run picked becomes a NOT PROVEN line that caps VERIFIED. The `--decide` choice is printed in the PR | **Fills** it for intake and for open choices. Assumptions made mid-implement are only prompted |
| PRs opened by the harness | The supervisor opens them. VERIFIED is ready, PARTIAL and FAILED are drafts | **Fills.** Confirms agent-pipeline's approach |
| Task states | 8 outcomes with distinct exit codes, plus 5 receipt verdicts | **Fills.** Two vocabularies are a warning: keep one |
| Plan gate before build | Spec-first is opt-in. The intent card asks only at a terminal and continues after 60 s. Backlog triage sends vague issues to a spec draft | **Challenges.** It deliberately doesn't block by default, and it repeats the auto-continue-on-timeout pattern we rejected for Devin |
| Timeout policy | BLOCKED never expires ("never a timer"). Live runs get a 15-minute stuck alert | **One data point for "wait forever".** No remind, escalate or expire |
| Caps that don't burn while waiting | Nothing runs while BLOCKED. Time on resume counts only active time | **Fills,** with a concrete rule: leave out gaps over 120 s before `run.resumed` |

## 5. Ideas worth borrowing, ranked

1. **Blind acceptance tests written before implement.**
   - How it works: a second session sees only the task and a repo map and writes the tests. The harness seals them by hash, holds back about 20%, puts back any changed test file after implement, and requires fail-on-base, pass-on-head.
   - Fills: the Gate. Size: medium.
   - In Sandcastle, run the author in its own sandbox with no repo mount, and keep held-out tests on the host. That gives the isolation Loki lacks.
2. **A credential-withheld worker, and a publish step with no agent.**
   - How it works: the sandbox gets dummy tokens and an empty `gh` config. The host applies the patch as data and opens the PR. In CI, use two jobs with different tokens.
   - Fills: harness-opened PRs and the trust boundary. Size: small.
3. **A verdict from facts, with a NOT PROVEN list, and draft-by-verdict.**
   - How it works: any unproven item holds back "ready". Set a commit status a branch rule can require.
   - Fills: the Gate and Delivery. Size: small.
4. **BLOCKED as an outcome, plus same-id resume.**
   - How it works: the Run exits. The resume skips finished stages, refuses if the base commit or model changed, and counts only active time against the cap.
   - Fills: pause and resume, and caps. Size: medium.
   - Fix Loki's holes: store the ticket-to-run link on disk, accept the reply on the ticket, and add our timeout policy (ADR 0003).
5. **Turn assumptions into a verdict effect.**
   - How it works: an open choice the run picked by itself caps the result below ready and is shown as "decided for you" in the PR.
   - Fills: an Assumption log with teeth. Size: small.
6. **A cheap deterministic readiness pre-score.**
   - How it works: regexes for TBD, open questions and hedges. Headless, record assumptions. With a person present, ask.
   - Fills: the Readiness check. Use it ahead of our model-based check, not instead of it. Size: small.
7. **A question card with choices, and a "decide for me" option that can be refused.**
   - How it works: the card lists choices. "Decide for me" is refused for questions about work outside the repo, and after a failed decide attempt.
   - Fills: Ask channel usability. Size: small.
8. **A config and lockfile fence.**
   - How it works: snapshot fenced files before each session and put them back after, unless the task names them.
   - Fills: Gate hardening. Size: small.

Don't borrow:

- the auto-continue intent timer;
- no default caps;
- bypassed permissions on the host;
- the legacy prompt "you do not ask questions".

## 6. Leads

- **Missing design docs:** `docs/v10/ENGINE.md` and `docs/v10/DECISIONS.md` are cited all over `loki-ts` but missing at `d4de271`. Check git history for the engine design.
- **Slack resume:** settle the disagreement by reading `findBlocked` in [run_outputs.ts](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/util/run_outputs.ts) against `startRun` in [slack_inbound.ts](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/contrib/slack_inbound.ts).
- **Dollar cap on resume:** it is unverified whether the cap counts spend from before `loki answer`. Only `priorSpend` for budget-stopped runs was seen ([budget_cap.ts#L112-L113](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/e10ext/budget_cap.ts#L112-L113)).
- **Native sandbox:** `dashboard/build_supervisor.py` uses `os_sandbox.py`. Check whether any user path confines agent sessions.
- **Internal eval:** "FireLater" benchmark notes in the code comments ([prove.ts#L4](https://github.com/asklokesh/loki-mode/blob/d4de2714fc98a1d599cb7882c1a11fdf62a1db99/loki-ts/src/engine10/stages/prove.ts#L4)) report that 4 of 7 runs labelled VERIFIED were broken before the prove stage. If the data is public, it is the only failure-rate evidence we have seen for a harness-run Gate.
- **PR follow-up:** compare `loki address` with Cyrus' `GitHubCiRouter` for the capped CI loop (survey idea 7).
