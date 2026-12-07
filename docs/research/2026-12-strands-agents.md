# Strands Agents (strandsagents.com)

Checked on 2026-12-07. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md). Repo metadata comes from `gh api repos/strands-agents/harness-sdk`, `/releases` and `orgs/strands-agents/repos` on that day. Prefixes:

- S = `https://strandsagents.com/` (the live site; its sitemap's `lastmod` is 2026-12-04)
- H = `https://github.com/strands-agents/harness-sdk/blob/d271a557f2762d0ee34a3bdb27c9be3f636a9d99/` (`main`, 2026-12-07). The site's pages are built from H`site/src/content/docs/`, and the SDK source is under H`strands-py/`, H`strands-ts/`, H`strands-rs/`, H`harness-*/`
- B = `https://github.com/strands-agents/box/blob/76af03dab327a022700d0b649ce7d935ba8acc12/` (the Box commit the site's Box pages were built from)
- D = `https://github.com/strands-agents/devtools/tree/49a05764a8d3e55c4bb29694b454e8b0091f35aa/` (Strands Factory, `main`, 2026-11-27)

The Box, Stash and Decider pages are imported from their own repos at build time (H`site/external-docs.config.json`). The imported pages pin their own links: Stash to `strands-agents/stash@d2de98f`, Decider to `strands-labs/strands-decider@3890a80`, the examples to `strands-agents/samples@0c1a4c4`.

Repo note: `strands-agents/sdk-python` now redirects to `strands-agents/harness-sdk`, a monorepo for Python, TypeScript and Rust. The old `strands-agents/docs` and `strands-agents/sdk-typescript` repos are archived (`gh api orgs/strands-agents/repos`). So the task brief's "docs repo" route was dead, and I read the docs from the site's own Markdown (`<page>/index.md`, the same text the site renders) and checked it against H.

## 1. Summary

- Strands is AWS's open source agent toolkit: an agent loop SDK in Python, TypeScript and Rust (the "Strands Harness SDK"), a pre-assembled coding-capable agent on top of it ("Strands harness"), plus Box (sandbox), Shell (in-process virtual shell), Stash (context-as-files), Evals and the Decider decision models (S`index.md`, S`faq/`). Security reports go to the AWS VDP (S`docs/user-guide/shell/security/`).
- License Apache-2.0. `harness-sdk` has 9,415 stars, 1,627 forks and 1,475 open issues. It was created 2025-05-14. Python `v1.0.0` shipped 2025-07-15, and the latest tags are `python/v1.69.0` and `typescript/v1.28.0` (both 2026-12-03). There are 168 releases in all, about 24 to 27 a month in Oct and Nov 2026 across the packages.
- Maturity is uneven. The SDK follows semver from 1.0 (S`docs/user-guide/sdk/versioning-and-support/`). The harness is `0.x`, and every minor may break (S`docs/user-guide/harness/versioning/`). Rust is a developer preview (`rust/v0.1.0`, 2026-12-01). Box is "in preview" (`v0.4.0`, 2026-12-04; S`box/`).
- **It drives raw models, not Claude Code.** The Anthropic provider calls the Messages API with an API key (S`docs/user-guide/sdk/model-providers/anthropic/`). None of the 165 entries in the integrations catalog is a Claude Code or Claude Agent SDK provider (S`integrations.json`). Claude Code appears only as a program that Box sandboxes and Stash feeds context to.
- Human-in-the-loop is an **interrupt**: the loop stops with `stop_reason="interrupt"`, the caller saves the session, and a later call resumes with answers keyed by interrupt id. That is the same "Run ends, new Run resumes" model lightsout already uses (ADR 0010). There is no timeout or default on an interrupt.
- The most relevant thing on the site is a blog post, not a doc page: **Strands Factory**, AWS's own open source software factory built on Strands (S`blog/introducing-strands-factory/`, D`strands-factory`). For its largest build it logged every decision it took on its own for people to review, and a maintainer still approves every merge. Both points bear on our ADRs (section 9).
- Recommendation: **borrow ideas, do not adopt.** Adopting would mean replacing `claude -p` with a raw-model loop. We would lose Claude Code's tools, CLAUDE.md and skill handling, and subscription billing, and gain little that we lack.

## 2. The model

### Agent loop and stop reasons

- The loop calls the model, runs any tools it asks for, appends results and repeats until the model stops asking (S`docs/user-guide/sdk/agents/agent-loop/`).
- Every result carries a typed stop reason: `end_turn`, `tool_use`, `cancelled`, `interrupt`, `limit_turns`, `limit_total_tokens`, `limit_output_tokens`, `limit_structured_output_attempts`, `max_tokens`, `stop_sequence`, `content_filtered`, `guardrail_intervened` (S`docs/user-guide/sdk/agents/lifecycle-controls/`). The source adds an undocumented `checkpoint` (H`strands-py/src/strands/types/event_loop.py#L50-L63`; see Leads).
- A tool error goes back to the model as an error result and does not end the loop (S`docs/user-guide/sdk/agents/agent-loop/`).
- One agent instance runs one invocation at a time. Overlap throws, or waits on a matching `idempotency_token` in Python (same page).

### Model providers

- First-party providers: Amazon Bedrock (the default), Anthropic, OpenAI, OpenAI Responses, Google, plus many more in Python only (Ollama, LiteLLM, Mistral, llama.cpp, SageMaker, Writer) (S`docs/user-guide/sdk/model-providers/`).
- Claude is supported two ways: direct with `ANTHROPIC_API_KEY`, or on Bedrock. In the harness, Claude on Bedrock goes through the Anthropic Messages API with Anthropic's Bedrock client, not Converse (S`docs/user-guide/harness/configure/model/`). The harness default model is `bedrock/global.anthropic.claude-opus-5-5` (S`docs/user-guide/harness/reference/configuration/`).
- An `aux_model` routes side calls (summaries, classifiers, judges) to a cheaper model (S`docs/user-guide/sdk/model-providers/`).

### Tools and MCP

- Custom tools from functions, "vended" tools in the SDK (shell, read, write, edit, http, web fetch, subagent, graph, swarm, handoff_to_user, stop and more), MCP servers, and agents as tools (S`docs/user-guide/sdk/tools/`, S`docs/user-guide/sdk/tools/vended-tools/`).
- The MCP client supports stdio, streamable HTTP and SSE, tool filters, prefixes, elicitation and progress (S`docs/user-guide/sdk/tools/mcp-tools/`).
- Tools in one model turn run concurrently by default; a sequential executor is opt-in (S`docs/user-guide/sdk/tools/executors/`).
- Background tasks let a slow tool run while the loop continues. After a restart, a task that was queued or working becomes `failed`; it is not resumed (S`docs/user-guide/sdk/tools/background-tasks/`).

### Structured output

- The schema is presented as a tool. Validation errors go back to the model, and `limits.structured_output_attempts` caps retries (S`docs/user-guide/sdk/agents/structured-output/`, S`faq/`).

### Sessions, state and persistence

- Three kinds of state: conversation history, agent state (key-value, not sent to the model), and per-invocation state (S`docs/user-guide/sdk/agents/state/`).
- `SnapshotSessionManager` saves one JSON snapshot (messages, state, conversation manager state, **interrupt state**, model state) after each invocation or each message. It can also keep immutable checkpoints for time travel (S`docs/user-guide/sdk/agents/session-management/`; the field list is in H`strands-py/src/strands/types/_snapshot.py#L37`).
- Storage backends: in-memory, local files (atomic temp-and-rename) and S3; anything with `write/read/delete/list` plugs in (S`docs/user-guide/sdk/storage/`).
- **Single writer only.** "The built-in managers take no distributed lock... overlapping invocations on the same session id overwrite each other's turns and neither call errors" (S`docs/user-guide/sdk/agents/session-management/`).
- Session files are trusted input; loading one from a cloned repo is unsafe (same page, and S`docs/user-guide/sdk/safety-security/trusted-message-history/`).

### Hooks, middleware, interventions, plugins

- **Hooks**: typed callbacks on lifecycle events (before/after invocation, model call, tool batch and tool call, plus node events for multi-agent). Some fields are writable: cancel a tool, swap the tool, rewrite its input or result, request a retry, end the turn, or `resume` with a follow-up invocation (S`docs/user-guide/sdk/agents/hooks-events/`).
- **Middleware** wraps one model or tool call and can retry, cache, reroute or short-circuit it (S`docs/user-guide/sdk/agents/middleware/`).
- **Interventions** are hooks that return typed decisions: `proceed`, `deny`, `guide` (cancel and give feedback), `confirm` (pause for a human), `transform`. They run in order, a deny short-circuits, and each handler sets `on_error` to `throw`, `proceed` (fail open) or `deny` (fail closed) (S`docs/user-guide/sdk/agents/interventions/`).
- **Plugins** bundle hooks and tools; Skills, GoalLoop, Todos and the context offloader are plugins (S`docs/user-guide/sdk/plugins/`).

### The harness

- One import gives a tuned agent: system prompt ("explore first, then act, confirm before anything irreversible, and verify before finishing"), `shell`, `read`, `write`, `edit`, `web_fetch`, `web_search`, `programmatic_tool_caller` and a background `generalist` subagent, plus context management, prompt caching, sessions and long-term memory, all on by default (S`docs/user-guide/harness/`).
- Its `environment` plugin injects the project's `AGENTS.md` (up to about 16 KB) each turn (S`docs/user-guide/harness/tools/todos-and-environment/`). Skills load from `./.agent/skills` (S`docs/user-guide/harness/configure/skills/`). Neither page mentions `CLAUDE.md` or `.claude/skills`.
- Sessions and memory default to `./.agent/` in the working directory (S`docs/user-guide/harness/configure/checkpoints-and-memory/`). For lightsout that would be inside the Target's worktree.
- Without an explicit sandbox, shell and file tools run on the host with the process's full rights: "The default is not a sandbox" (S`docs/user-guide/harness/tools/shell-and-files/`).

## 3. Human-in-the-loop

### How it works

- A hook (`BeforeToolCallEvent`, `BeforeToolsEvent`) or a tool calls `interrupt(name, reason)`. The agent stops with `stop_reason="interrupt"` and returns `result.interrupts`, each with an opaque `id`. The caller resumes by invoking the agent with `interruptResponse` blocks keyed by those ids; the same `interrupt()` call then returns the answer (S`docs/user-guide/sdk/interrupts/`).
- Completed tool results in an interrupted batch are kept, so on resume the loop runs only the remaining tools and does not call the model again (same page). The pending tool execution is stored in the interrupt state (H`strands-py/src/strands/interrupt.py#L50-L82`).
- Resume validation: every response must name a pending interrupt id and must not be `None`, or the call throws (H`strands-py/src/strands/interrupt.py#L124-L163`).
- `handoff_to_user` is a vended tool the model can call to stop and ask; it uses the same interrupt path (S`docs/user-guide/sdk/tools/vended-tools/handoff-to-user/`).
- Interrupts also work in Graph and Swarm through `BeforeNodeCallEvent`, and they propagate out of agents used as tools (S`docs/user-guide/sdk/interrupts-multi-agent/`).
- Over A2A (Python only), an interrupt puts the task in `input_required`. The server rejects an answer that does not match a pending interrupt id, that answers one id twice, that is null, or that comes mixed with other content, "so a refused answer leaves the interrupt pending" (S`docs/user-guide/sdk/multi-agent/agent-to-agent/`).

### Approval of tool calls

- The `HumanInTheLoop` intervention gates tool calls: an allow-list, negated tools (`!delete_files`) that always ask, "trust" answers that approve a tool for the rest of the session, and an optional risk classifier (an LLM judge or a small decision model) that asks only about risky calls. If the classifier call fails, it asks a person (S`docs/user-guide/sdk/agents/approve-before-acting/`, S`docs/user-guide/sdk/agents/interventions/human-in-the-loop/`).
- The answer comes by interrupt/resume (default), stdin, or your own callback (same page).
- Hard limits come before approval: Cedar (or Dogwood, Cedar with rules over the session's history) denies what no policy permits, so a person never sees it (S`docs/user-guide/sdk/agents/interventions/cedar-authorization/`, S`docs/user-guide/sdk/agents/interventions/dogwood-authorization/`).

### Does a wait survive a restart?

- **Yes, if you add a session manager.** "Persist interrupt state with a session manager so a user can answer later, in a new agent session" (S`docs/user-guide/sdk/interrupts/`). The snapshot holds `interrupt_state` (H`strands-py/src/strands/types/_snapshot.py#L37`). Nothing runs while waiting; it is a saved file.
- The worked example is an order-approval graph on AgentCore Runtime, with session state in S3 between stateless HTTP calls (S`examples/python/human-in-the-loop-approval-agent/`).
- **No deadline and no default.** I found no timeout on an interrupt in the docs or in H`strands-py/src/strands/interrupt.py`. A timeout is the caller's job. `HumanInTheLoop` with `ask="stdio"` blocks a process.
- Exceptions: an interrupt inside a backgrounded subagent fails that task instead of pausing (S`docs/user-guide/harness/configure/background-tasks/`), and the stateless high-concurrency pattern "does not resume interrupts" (S`docs/user-guide/sdk/agents/lifecycle-controls/`).

## 4. Multi-agent

- **Agents as tools**: an orchestrator calls specialists, each with a fresh context per call by default; `delegate=True` returns the specialist's answer unchanged (S`docs/user-guide/sdk/multi-agent/agents-as-tools/`).
- **Workflow in your code**: call agents in order and pass results along; the docs recommend this for fixed steps (S`docs/user-guide/sdk/multi-agent/workflow/`).
- **Graph**: nodes and edges you define, conditional edges, cycles with execution limits, node and total timeouts, nested graphs and swarms, remote A2A nodes. Python and TypeScript differ (OR versus AND joins, batch versus eager scheduling, fail-fast versus fail-result) (S`docs/user-guide/sdk/multi-agent/graph/`). Rust has no Graph or Swarm (S`docs/user-guide/sdk/multi-agent/multi-agent-patterns/`).
- **Swarm**: agents hand off to each other; Python defaults are 20 handoffs, 20 iterations, 15 min total and 5 min per node; TypeScript defaults are unbounded and warn (S`docs/user-guide/sdk/multi-agent/swarm/`).
- **A2A**: call remote agents and serve your own; `context_id` "is not an authentication boundary" (S`docs/user-guide/sdk/multi-agent/agent-to-agent/`).
- **Mapping to lightsout.** A Graph could express intake → plan → build → verify → ship, with a `BeforeNodeCallEvent` interrupt as the plan gate (S`docs/user-guide/sdk/multi-agent/multi-agent-patterns/`). It adds nothing we need: our states are already plain code (ADR 0005), and the docs themselves say a fixed sequence belongs in application code. Seal/build separation maps to two agents that share nothing, which is what we already do with two `claude -p` sessions (ADR 0006). The Strands Factory authors make the same point for review: "a reviewer that has read the author's reasoning tends to agree with it" (S`blog/introducing-strands-factory/`).

## 5. Caps and safety

### Caps

- Per-invocation `limits`: `turns`, `total_tokens`, `output_tokens`, `structured_output_attempts` (H`strands-py/src/strands/types/agent.py#L154-L190`). They are checked at the top of each loop, so one turn can overshoot, and "the limit caps tokens, not cost" (S`docs/user-guide/sdk/agents/agent-loop/`).
- **No dollar cap and no wall-clock cap.** Time is your watchdog calling `agent.cancel()` or a `cancelSignal`; cancellation is cooperative inside a running tool (S`docs/user-guide/sdk/agents/lifecycle-controls/`, S`docs/user-guide/sdk/deploy/operating-agents-in-production/`).
- A cost **estimate** exists in Python only (`GenAIPricesEstimator`, from third-party list prices, with a long list of what it leaves out) (S`docs/user-guide/sdk/plugins/genai-prices-estimator/`).
- Tool-call quotas are a hook recipe ("Limit Tool Counts") or a Cedar/Dogwood rule (S`docs/user-guide/sdk/agents/hooks/`).
- By comparison, `claude -p` already gives us `--max-turns` and `--max-budget-usd`, and our wrapper owns the wall clock (`src/agent.ts`).

### Retries

- Model errors retry 5 times (6 attempts), exponential backoff from 4 s, capped at 128 s in Python; throttling only in Python, throttling and network errors in TypeScript (S`docs/user-guide/sdk/agents/retry-strategies/`).
- Tool retries are a hook (`AfterToolCallEvent.retry`) (S`docs/user-guide/sdk/agents/hooks/`).
- `GoalLoop` re-invokes the agent until a validator passes, with `max_attempts` and `timeout`; the validator can be a function that runs the test suite (S`docs/user-guide/sdk/plugins/goal-loop/`). This is our Gate-with-repair-rounds, inside the agent.

### Guardrails

- Bedrock Guardrails on the model, or shadow-mode checks via hooks; other providers have none built in (S`docs/user-guide/sdk/safety-security/guardrails/`).
- PII redaction is not done in the SDK's own telemetry; you add it at a library or collector (S`docs/user-guide/sdk/safety-security/pii-redaction/`).

### Sandboxing

- **SDK sandbox**: a pluggable backend for shell, code and file operations. It ships Docker (`docker exec` into a running container) and SSH in Python and TypeScript; Rust has none. The default backend is the host (S`docs/user-guide/sdk/sandbox/`, S`docs/user-guide/sdk/sandbox/available-sandboxes/`).
- **Strands Shell**: a Rust, Bourne-compatible shell that runs in your process with a virtual filesystem, URL allow-list with SSRF guard, and credentials injected per URL. It is "a mediation layer, not a hardened sandbox". It runs on macOS, Linux and WASM (S`docs/user-guide/shell/how-it-works/`, S`docs/user-guide/shell/security/`).
- **Strands Box**: an OS sandbox that runs Claude Code, Codex, Kiro CLI or your own program, with Dogwood policy over each shell command, network request and MCP call, and credentials held outside the box (S`box/`, S`docs/user-guide/box/how-box-works/`). Details that matter for lightsout:
  - It runs Claude Code's native binary, and a `@box/claude-subscription` pack covers a Pro or Max plan instead of Bedrock (S`docs/user-guide/box/quickstart/`).
  - **macOS on Apple silicon and Linux only. No Windows**, and WSL is not mentioned (S`docs/user-guide/box/install/`).
  - **A program in a box cannot listen on a port**, even on `127.0.0.1`, so dev servers and e2e runs fail inside it (S`docs/user-guide/box/limitations/`).
  - Policy rules over files cover only the box's shell and Python, not the agent's own Read/Edit tools or programs like `git` (S`docs/user-guide/box/policies/`).
  - A policy can key on history, for example "`git commit` runs only when a `cargo test` exited `0` in the last hour" (S`docs/user-guide/box/reference/policy/`).
  - `box run <profile> -- <args>` passes arguments to the agent, and redirected output is handled (S`docs/user-guide/box/reference/cli/`). I did not test `claude -p` through it.
  - Its limitations page lists the files an agent can **plant to run code outside the box later**: `.git/hooks/*`, `.git/config` (`core.hooksPath`, `core.fsmonitor`, aliases), `.claude/settings.json`, `.mcp.json`, `package.json` scripts, `.npmrc`, build files, `.envrc`, `.vscode/` (S`docs/user-guide/box/limitations/`). This list applies to lightsout today; see section 9.

## 6. Observability and evals

- OpenTelemetry traces with agent, cycle, model and tool spans and GenAI semantic-convention attributes, including cache tokens; export to any OTLP backend (S`docs/user-guide/sdk/observability-evaluation/traces/`).
- Metrics on every result: tokens (with cache reads and writes), latency, cycles, per-tool counts and errors, plus in-memory timing traces (S`docs/user-guide/sdk/observability-evaluation/metrics/`).
- Cost is tokens only, except the Python estimator above.
- **Strands Evals** (Python): experiments of cases, a task and evaluators. Evaluators are LLM judges at output, tool, trace or session level, or deterministic checks (`Equals`, `ToolCalled`, `StateEquals`). Detectors diagnose failed runs. There are user and tool simulators, chaos testing, red teaming, an optimizer that searches prompts and settings, and a CLI with exit codes for CI (S`docs/user-guide/evals-sdk/how-evaluation-works/`, S`docs/user-guide/evals-sdk/cli/`, S`docs/user-guide/evals-sdk/optimization/`). Judges default to Claude on Bedrock (S`docs/user-guide/evals-sdk/quickstart/`).

## 7. Deployment

- The SDK is a library in your process with "no hosted control plane, scheduler, or database" (S`docs/user-guide/migrate/choosing-an-agent-foundation/`). That part is portable.
- Guides cover AgentCore Runtime, Lambda, Fargate, App Runner, EKS, EC2, Docker, Kubernetes, Terraform and the Nx plugin (S`docs/user-guide/sdk/deploy/`). All the named managed targets are AWS.
- AWS-tied: Bedrock as the default provider, Bedrock Guardrails, AgentCore (Runtime, Memory, Gateway, Identity, Evaluations), the S3 session store, Stash's first-party sources, and Strands Factory, which runs only on AgentCore with CDK (S`blog/introducing-strands-factory/`).
- Portable: the loop, the Anthropic/OpenAI/Google providers, local file sessions, OTel export, and Evals with a non-Bedrock judge.

## 8. Strands Factory (the vendor's own factory)

This is a blog post and the `devtools` repo, not a doc page, but it is the closest thing on the site to lightsout.

- It triages and reproduces issues, opens tested PRs, reviews PRs and runs scheduled jobs, reached from GitHub mentions, Slack, a web app, a CLI and editors (S`blog/introducing-strands-factory/`).
- The agent runtime holds the GitHub token, sessions and memory and **has no shell**. Every command runs in a separate sandbox runtime with no secrets. "If no sandbox is configured, the agent refuses to start" (same post).
- Its GitHub account has the standing of an outside contributor and pushes to a fork. "A maintainer has to approve that pull request before it merges." Planned next: auto-merge for **low-risk changes from maintainers**, classified first by deterministic rules ("who wrote the change, how big it is, whether it touches dependencies, CI or agent instructions, and whether it removes or skips tests"), then a small model (same post).
- "The agent doesn't decide when it's done": a goal loop hands the work to a critic agent with the same tools, which reruns tests and checks the PR exists, against a `GOALS.md` per skill, for up to three attempts (same post).
- For their Rust SDK build they had the factory log **every decision it made on its own**: 291 decisions, all reviewed by people, 24 (about 8%) revised, then the build was rerun (same post).
- Long builds ran as a fresh session every nine hours that "worked out where the build stood by reading the branch" rather than trusting earlier sessions' memory (same post).

## 9. Mapping to lightsout

| lightsout part | What Strands offers | Verdict |
|---|---|---|
| `ticket` Ask channel, durable wait (ADR 0010) | Interrupt + session snapshot; answers bound to interrupt ids; A2A rejects unbound answers | **Same model as ours.** No ticket channel and no poller; the caller supplies both. |
| Timeout policy (ADR 0003) | None on interrupts | **Gap confirmed.** Nothing to borrow. |
| Gate the agent cannot touch (ADR 0006) | GoalLoop and a critic agent run inside the agent's process; Box policy can gate `git commit` on a passing test | Strands Factory's enforced gate is GitHub branch protection, not the critic. **Confirms ADR 0006.** |
| Assumption log | Strands Factory's decision log | **Strong outside evidence for our Assumption log.** The SDK itself has nothing. |
| Caps | Turns and tokens, cooperative cancel; no dollar or wall-clock cap | `claude -p` plus our wrapper already covers more. |
| Sandbox upgrade path (ADR 0008, 0009) | Box runs Claude Code natively under policy | **New candidate**, but macOS/Linux only and no listening ports. Same limits as `bwrap()` under WSL2 for work Targets. |
| Draft PR and auto-merge (ADR 0012) | Strands Factory: human approval on every merge, risk rules planned | **Mild challenge**, see below. |
| Task states (ADR 0005) | Typed stop reasons; Graph statuses | Nothing new. |

### What adopting would give us

- Typed stop reasons and limits in-process instead of parsing `claude -p` JSON.
- Interrupts that keep finished tool results and resume mid-batch, instead of ending the Run at the end of a turn.
- Cedar/Dogwood policy and typed interventions on every tool call, in our own process.
- OTel traces with per-tool metrics, and the Evals SDK.
- Bedrock and other providers, if we ever wanted them.

### What it would cost us

- **Claude Code itself.** Its tools, permission model, `CLAUDE.md` and `.claude/` skills, hooks and plugins would go. The harness reads `AGENTS.md` and `./.agent/skills` instead (section 2). ADR 0009 chose `claude -p` deliberately.
- **Billing.** The Anthropic provider takes an API key; there is no subscription sign-in (S`docs/user-guide/sdk/model-providers/anthropic/`). lightsout runs Claude Code, which can run on the user's subscription (ADR 0001).
- **Windows.** Box, Shell and Stash list no Windows support; the TypeScript `bash` vended tool is Unix only (S`docs/user-guide/sdk/tools/vended-tools/shell/`). lightsout runs on a Windows host.
- **Target hygiene.** Harness defaults write `./.agent/sessions` and `./.agent/memory` into the working directory, which would be the Target's worktree, against "a Target never holds lightsout's files".
- **Churn.** The harness is `0.x` with breaking minors, and the SDK shipped 69 Python minors in 17 months.
- The vendor's benchmark claims Claude Code costs about 2.1x per trial versus Strands harness on Claude models at similar accuracy (S`blog/we-ran-94000-trials-to-measure-the-cost-of-harness-choice/`). It is a vendor benchmark, and it prices tokens; it does not apply to a flat subscription.

### Findings that challenge an ADR

- **ADR 0012 (auto-merge after sealed tests).** The vendor's own factory does not auto-merge at all yet, and its plan adds deterministic risk rules before any model judgement. This does not overturn ADR 0012: our Target is personal and sealed tests are a stronger check than theirs. It does suggest a cheap extra filter (idea 3 below).
- **ADR 0008 (accepted same-user risk).** Box's "plant code" list names a concrete path we have not closed: the agent can write `.git/hooks/*` or `.git/config` (both shared by every worktree of the Target), and lightsout's own `git commit` (`src/run.ts`, for leftover changes and the sealed tests) and `git push` (`src/delivery.ts`) then run that code as the user, after the agent has exited. `src/git.ts` sets only `core.autocrlf`. This is within the risk ADR 0008 accepted, but it is cheap to close (idea 1).
- **ADR 0008/0009 (upgrade path).** Box should be named next to `bwrap()` as a sandbox candidate. It has the same blocker for work Targets (no Windows filesystem, no listening ports for e2e).

## 10. Recommendation

**Borrow specific ideas. Do not adopt the SDK or the harness.** Our core bet (Claude Code as the agent, orchestration in our own code) is the one the Strands docs themselves describe for a fixed sequence of steps, and the durable-wait model is the one we already chose.

Ideas worth borrowing, ranked:

1. **Stop the agent's git changes from running in lightsout's process.** Run lightsout's own `git commit` and `git push` with `core.hooksPath` pointed at an empty folder, and fail the Run if `.git/config` changed during it. The Gate already runs the Target's checks. Touches ADR 0008 (accepted risks), `src/git.ts`, `src/run.ts`, `src/delivery.ts`. Caveat: a Target that relies on its own commit hooks (husky and the like) loses them for lightsout's commits; the Gate should run those checks instead. Source: S`docs/user-guide/box/limitations/`.
2. **Bind each answer to a question id, and reject answers that don't bind.** Put an id in each question comment; a reply that names an unknown or already-answered id, or answers nothing, leaves the question open. Touches ADR 0010, `src/run.ts`, `src/notify.ts`. Source: S`docs/user-guide/sdk/multi-agent/agent-to-agent/` (also fabro idea 1).
3. **Deterministic risk rules before auto-merge.** Even with passing sealed tests, keep the PR as a draft if the diff touches dependencies or lockfiles, CI config, agent instruction files (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `.mcp.json`), or removes or skips tests. Touches ADR 0012, `src/run.ts`, `src/delivery.ts`. Source: S`blog/introducing-strands-factory/`.
4. **Make the Assumption list easier to review.** Strands Factory reviewed 291 logged decisions and revised 8%. Sort Assumptions by risk in the PR body and flag the ones that touch a public API or schema. Touches `src/delivery.ts` (`prBody`). Source: same post.
5. **Fail closed when a check itself errors.** Copy the intervention rule: a security handler uses `on_error=deny`, and Cedar engine failures always deny. Check that a crash in the private check or the sealed-test runner counts as refused, never as passed. Touches ADR 0006, `src/gate.ts`. Source: S`docs/user-guide/sdk/agents/interventions/`, S`docs/user-guide/sdk/agents/interventions/cedar-authorization/`.
6. **A fresh-session rule for long Tasks.** Strands Factory restarts every nine hours and rebuilds its picture from the branch, not from memory. If a Task ever outgrows one Run, resume from the branch and the Task record rather than `--resume` of a very long session. Touches ADR 0010. Source: S`blog/introducing-strands-factory/`.

Not worth copying:

- **Classifier-chosen approvals** (`HumanInTheLoop` "smart"/"auto"). It is a model judgement; the docs say so themselves, and "auto" can change behaviour in a minor release (S`docs/user-guide/sdk/agents/interventions/human-in-the-loop/`). Our risk split is set by the agent per question and enforced by code.
- **A critic agent as the done-check.** It is the LLM judge ADR 0006 rejected. Strands Factory keeps a human merge gate behind it.
- **Session files in the working directory** (`./.agent/`).

## 11. Leads

- **The experimental `checkpoint` stop reason**: a pause at "after_model" or "after_tools" for durable execution, resumed with `checkpointResume` (H`strands-py/src/strands/experimental/checkpoint/checkpoint.py#L1-L30`). It is not in the user guide.
- **Strands Factory's security model and skills**: D`strands-factory/docs/security.md` and the 14 skills with `GOALS.md` under D`strands-factory/harness/src/strandly/skills`. I read only the blog post.
- **Box on Linux under WSL2**: Box needs glibc 2.34 or later (S`docs/user-guide/box/install/`) and permission to create its sandbox (S`docs/user-guide/box/reference/linux-requirements/`); whether that works in WSL2 is undocumented.
- **Box tool grammars**: a policy that reads a `git` command line as one action, such as `push` (S`docs/user-guide/box/guides/tool-grammars/`). It is a model for a Gate rule like "no push unless the Gate passed in this Run".
- **Strands Evals over our own Runs**: deterministic evaluators plus the trace-based detectors could score past lightsout Runs if we exported traces. It needs Python and a judge model.

## Appendix: Pages read

Found: the sitemap (S`sitemap-index.xml` → S`sitemap-0.xml`) lists 1,330 URLs: 448 documentation, landing and example pages; 582 API reference pages (396 TypeScript, 185 Python, 1 Rust); 45 blog posts; 255 changelog entries.

Read: all 448 documentation, landing and example pages, at two depths.

- **Full**: 126 pages, read in full prose (code blocks stripped, link targets shortened). These are the pages about the loop, sessions, state, hooks, interrupts, interventions, multi-agent, caps, retries, safety, sandbox, storage, observability, the harness, Box's core pages, Shell's security model, Stash's overview, the learning course, the home page, the FAQ and the HITL example.
- **Skim**: 322 pages, read as intro and headings, plus keyword searches of the full text: every page for Windows, WSL and Claude Code, and the Box pages for subscription sign-in and non-interactive runs. Where a skimmed page mattered (Dogwood, Box policy, Box CLI), I read the relevant section in full. These are model-provider pages, Bidi (voice), Evals evaluator, simulator, red-team and optimizer pages, Decider pages, Box reference pages, Stash reference and source pages, deploy-target walkthroughs, integration listings and migration guides.
- `examples/` and `integrations/` have no `index.md` (HTTP 404), so I read their rendered HTML instead.
- Six pages timed out on the first fetch and loaded on retry; none failed.

API reference: I read the three index pages (S`docs/api/python/`, S`docs/api/typescript/`, S`docs/api/rust/`) and two pages the guides point to for HITL (S`docs/api/python/strands.interrupt/`, S`docs/api/python/strands.session.snapshot_session_manager/`). I checked those features in H source instead of reading more API pages. The other 577 API pages were not read.

Blog: 2 of 45 read in full (S`blog/introducing-strands-factory/`, S`blog/we-ran-94000-trials-to-measure-the-cost-of-harness-choice/`). The other 43 posts and all 255 changelog entries are not documentation and were not read beyond their titles in the sitemap.

Each page below is marked **F** (full) or **S** (skim).


### (root) (1)

- F https://strandsagents.com/

### box (1)

- F https://strandsagents.com/box/

### decider (1)

- S https://strandsagents.com/decider/

### docs/contribute (5)

- F https://strandsagents.com/docs/contribute/
- S https://strandsagents.com/docs/contribute/contributing/core-sdk/
- S https://strandsagents.com/docs/contribute/contributing/documentation/
- S https://strandsagents.com/docs/contribute/contributing/extensions/
- S https://strandsagents.com/docs/contribute/contributing/feature-proposals/

### docs/integrations (41)

- F https://strandsagents.com/docs/integrations/agent-extensions/strands-code-agent/
- S https://strandsagents.com/docs/integrations/get-featured/
- S https://strandsagents.com/docs/integrations/integrations/ag-ui/
- F https://strandsagents.com/docs/integrations/interventions/overview/
- F https://strandsagents.com/docs/integrations/interventions/strands-agt/
- S https://strandsagents.com/docs/integrations/memory-stores/agentcore-memory-store/
- S https://strandsagents.com/docs/integrations/memory-stores/overview/
- S https://strandsagents.com/docs/integrations/memory-stores/strands-dakera/
- S https://strandsagents.com/docs/integrations/model-providers/clova-studio/
- S https://strandsagents.com/docs/integrations/model-providers/cohere/
- S https://strandsagents.com/docs/integrations/model-providers/crusoe/
- S https://strandsagents.com/docs/integrations/model-providers/fireworksai/
- S https://strandsagents.com/docs/integrations/model-providers/mlx/
- S https://strandsagents.com/docs/integrations/model-providers/nebius-token-factory/
- S https://strandsagents.com/docs/integrations/model-providers/nvidia-nim/
- S https://strandsagents.com/docs/integrations/model-providers/openrouter/
- S https://strandsagents.com/docs/integrations/model-providers/orcarouter/
- S https://strandsagents.com/docs/integrations/model-providers/ovhcloud-ai-endpoints/
- S https://strandsagents.com/docs/integrations/model-providers/sglang/
- S https://strandsagents.com/docs/integrations/model-providers/vllm/
- S https://strandsagents.com/docs/integrations/model-providers/xai/
- S https://strandsagents.com/docs/integrations/plugins/agent-control/
- S https://strandsagents.com/docs/integrations/plugins/agentcore-payments/
- S https://strandsagents.com/docs/integrations/plugins/agentcore-tool-search/
- S https://strandsagents.com/docs/integrations/plugins/datadog-ai-guard/
- S https://strandsagents.com/docs/integrations/plugins/s3-vectors-memory/
- S https://strandsagents.com/docs/integrations/session-managers/agentcore-memory/
- S https://strandsagents.com/docs/integrations/session-managers/strands-valkey-session-manager/
- F https://strandsagents.com/docs/integrations/storage/github/
- F https://strandsagents.com/docs/integrations/storage/overview/
- S https://strandsagents.com/docs/integrations/tools/strands-apify/
- S https://strandsagents.com/docs/integrations/tools/strands-deepgram/
- S https://strandsagents.com/docs/integrations/tools/strands-google/
- S https://strandsagents.com/docs/integrations/tools/strands-hubspot/
- S https://strandsagents.com/docs/integrations/tools/strands-perplexity/
- S https://strandsagents.com/docs/integrations/tools/strands-spraay/
- S https://strandsagents.com/docs/integrations/tools/strands-sql/
- S https://strandsagents.com/docs/integrations/tools/strands-teams/
- S https://strandsagents.com/docs/integrations/tools/strands-telegram-listener/
- S https://strandsagents.com/docs/integrations/tools/strands-telegram/
- S https://strandsagents.com/docs/integrations/tools/utcp/

### docs/labs (23)

- F https://strandsagents.com/docs/labs/
- S https://strandsagents.com/docs/labs/strands-decider/data-card/
- S https://strandsagents.com/docs/labs/strands-decider/deployment/lambda/
- S https://strandsagents.com/docs/labs/strands-decider/deployment/local/
- S https://strandsagents.com/docs/labs/strands-decider/deployment/sagemaker/
- S https://strandsagents.com/docs/labs/strands-decider/deployment/terraform/
- S https://strandsagents.com/docs/labs/strands-decider/inference/
- S https://strandsagents.com/docs/labs/strands-decider/introduction/
- S https://strandsagents.com/docs/labs/strands-decider/models/
- S https://strandsagents.com/docs/labs/strands-decider/models/2b-qwen3-5/
- S https://strandsagents.com/docs/labs/strands-decider/models/12b-gemma4-v2/
- S https://strandsagents.com/docs/labs/strands-decider/models/12b-gemma4/
- S https://strandsagents.com/docs/labs/strands-decider/models/26b-a4b-gemma4-v2/
- S https://strandsagents.com/docs/labs/strands-decider/models/26b-a4b-gemma4/
- S https://strandsagents.com/docs/labs/strands-decider/models/31b-gemma4-v2/
- S https://strandsagents.com/docs/labs/strands-decider/models/e2b-gemma4-v2/
- S https://strandsagents.com/docs/labs/strands-decider/models/e2b-gemma4/
- S https://strandsagents.com/docs/labs/strands-decider/models/e4b-gemma4-v2/
- S https://strandsagents.com/docs/labs/strands-decider/models/e4b-gemma4/
- S https://strandsagents.com/docs/labs/strands-decider/overview/
- S https://strandsagents.com/docs/labs/strands-decider/quickstart/
- S https://strandsagents.com/docs/labs/strands-decider/training/
- S https://strandsagents.com/docs/labs/strands-decider/understanding/

### docs/learning (14)

- F https://strandsagents.com/docs/learning/adding-callbacks-and-response-streaming/
- F https://strandsagents.com/docs/learning/agent-plugins-and-skills/
- S https://strandsagents.com/docs/learning/context-engineering-and-conversation-management/
- F https://strandsagents.com/docs/learning/control-your-agent-with-hooks/
- F https://strandsagents.com/docs/learning/deploying-agents-to-the-cloud/
- F https://strandsagents.com/docs/learning/evaluating-agents/
- F https://strandsagents.com/docs/learning/give-your-agent-tools-using-mcp/
- F https://strandsagents.com/docs/learning/how-agents-really-work/
- F https://strandsagents.com/docs/learning/improve-agent-reliability-with-strands-steering/
- F https://strandsagents.com/docs/learning/multi-agent-patterns-agent-swarms/
- F https://strandsagents.com/docs/learning/multi-agent-patterns-agents-as-tools/
- F https://strandsagents.com/docs/learning/multi-agent-patterns-graph-workflows/
- F https://strandsagents.com/docs/learning/persistent-memory-with-session-managers/
- F https://strandsagents.com/docs/learning/switching-model-providers/

### docs/user-guide/box (44)

- F https://strandsagents.com/docs/user-guide/box/core/quickstart/
- S https://strandsagents.com/docs/user-guide/box/credentials/
- S https://strandsagents.com/docs/user-guide/box/file-rules/
- S https://strandsagents.com/docs/user-guide/box/guides/add-an-mcp-server/
- S https://strandsagents.com/docs/user-guide/box/guides/deploy-to-agentcore-runtime/
- S https://strandsagents.com/docs/user-guide/box/guides/deploy-to-eks/
- S https://strandsagents.com/docs/user-guide/box/guides/deploy-to-google-cloud/
- S https://strandsagents.com/docs/user-guide/box/guides/network-and-credentials/
- S https://strandsagents.com/docs/user-guide/box/guides/record-telemetry/
- F https://strandsagents.com/docs/user-guide/box/guides/run-strands-harness/
- S https://strandsagents.com/docs/user-guide/box/guides/strands-cli-telemetry/
- S https://strandsagents.com/docs/user-guide/box/guides/tool-grammars/
- F https://strandsagents.com/docs/user-guide/box/guides/write-a-policy/
- S https://strandsagents.com/docs/user-guide/box/guides/write-mcp-policy/
- S https://strandsagents.com/docs/user-guide/box/guides/write-shell-policy/
- F https://strandsagents.com/docs/user-guide/box/how-box-works/
- F https://strandsagents.com/docs/user-guide/box/install/
- F https://strandsagents.com/docs/user-guide/box/limitations/
- S https://strandsagents.com/docs/user-guide/box/packs/
- S https://strandsagents.com/docs/user-guide/box/plugins/
- F https://strandsagents.com/docs/user-guide/box/policies/
- S https://strandsagents.com/docs/user-guide/box/profiles/
- F https://strandsagents.com/docs/user-guide/box/quickstart/
- S https://strandsagents.com/docs/user-guide/box/reference/box-config/
- S https://strandsagents.com/docs/user-guide/box/reference/cli/
- S https://strandsagents.com/docs/user-guide/box/reference/cloud-deployments/
- S https://strandsagents.com/docs/user-guide/box/reference/configuration/
- S https://strandsagents.com/docs/user-guide/box/reference/files/
- S https://strandsagents.com/docs/user-guide/box/reference/linux-requirements/
- S https://strandsagents.com/docs/user-guide/box/reference/macos-requirements/
- S https://strandsagents.com/docs/user-guide/box/reference/message-codes/
- S https://strandsagents.com/docs/user-guide/box/reference/packs/
- S https://strandsagents.com/docs/user-guide/box/reference/plugins/
- S https://strandsagents.com/docs/user-guide/box/reference/policies/
- S https://strandsagents.com/docs/user-guide/box/reference/policy-actions/
- S https://strandsagents.com/docs/user-guide/box/reference/policy/
- S https://strandsagents.com/docs/user-guide/box/reference/profiles/
- S https://strandsagents.com/docs/user-guide/box/reference/python/
- S https://strandsagents.com/docs/user-guide/box/reference/shell/
- S https://strandsagents.com/docs/user-guide/box/reference/starters/
- F https://strandsagents.com/docs/user-guide/box/security/
- S https://strandsagents.com/docs/user-guide/box/security/native-filesystem-policy/
- S https://strandsagents.com/docs/user-guide/box/starters/
- S https://strandsagents.com/docs/user-guide/box/troubleshooting/

### docs/user-guide/build-with-ai (1)

- F https://strandsagents.com/docs/user-guide/build-with-ai/

### docs/user-guide/evals-sdk (72)

- F https://strandsagents.com/docs/user-guide/evals-sdk/
- S https://strandsagents.com/docs/user-guide/evals-sdk/chaos_testing/
- S https://strandsagents.com/docs/user-guide/evals-sdk/cli/
- S https://strandsagents.com/docs/user-guide/evals-sdk/cli/diagnose/
- S https://strandsagents.com/docs/user-guide/evals-sdk/cli/generate/
- S https://strandsagents.com/docs/user-guide/evals-sdk/cli/report/
- S https://strandsagents.com/docs/user-guide/evals-sdk/cli/run/
- S https://strandsagents.com/docs/user-guide/evals-sdk/cli/ui/
- S https://strandsagents.com/docs/user-guide/evals-sdk/detectors/
- S https://strandsagents.com/docs/user-guide/evals-sdk/detectors/diagnosis/
- S https://strandsagents.com/docs/user-guide/evals-sdk/detectors/failure_detection/
- S https://strandsagents.com/docs/user-guide/evals-sdk/detectors/root_cause_analysis/
- S https://strandsagents.com/docs/user-guide/evals-sdk/eval-sop/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/coherence_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/conciseness_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/correctness_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/custom_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/deterministic_evaluators/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/failure_communication_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/faithfulness_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/goal_success_rate_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/harmfulness_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/helpfulness_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/instruction_following_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/interactions_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/multimodal_correctness_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/multimodal_faithfulness_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/multimodal_instruction_following_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/multimodal_output_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/multimodal_overall_quality_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/output_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/partial_completion_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/recovery_strategy_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/refusal_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/response_relevance_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/skill_instruction_following_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/skill_selection_accuracy_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/stereotyping_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/structured_output_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/tool_parameter_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/tool_selection_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/trajectory_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/evaluators/typed_rubric_evaluator/
- S https://strandsagents.com/docs/user-guide/evals-sdk/experiment_generator/
- F https://strandsagents.com/docs/user-guide/evals-sdk/how-evaluation-works/
- S https://strandsagents.com/docs/user-guide/evals-sdk/how-to/agentcore_evaluation_dashboard/
- S https://strandsagents.com/docs/user-guide/evals-sdk/how-to/eval_task/
- S https://strandsagents.com/docs/user-guide/evals-sdk/how-to/experiment_management/
- S https://strandsagents.com/docs/user-guide/evals-sdk/how-to/result_caching/
- S https://strandsagents.com/docs/user-guide/evals-sdk/how-to/serialization/
- S https://strandsagents.com/docs/user-guide/evals-sdk/how-to/trace_providers/
- S https://strandsagents.com/docs/user-guide/evals-sdk/optimization/
- S https://strandsagents.com/docs/user-guide/evals-sdk/optimization/entry_routes/
- S https://strandsagents.com/docs/user-guide/evals-sdk/optimization/objectives/
- S https://strandsagents.com/docs/user-guide/evals-sdk/optimization/quickstart/
- S https://strandsagents.com/docs/user-guide/evals-sdk/optimization/results/
- S https://strandsagents.com/docs/user-guide/evals-sdk/optimization/search/
- S https://strandsagents.com/docs/user-guide/evals-sdk/optimization/tunables/
- F https://strandsagents.com/docs/user-guide/evals-sdk/quickstart/
- S https://strandsagents.com/docs/user-guide/evals-sdk/red-teaming/
- S https://strandsagents.com/docs/user-guide/evals-sdk/red-teaming/custom_cases/
- S https://strandsagents.com/docs/user-guide/evals-sdk/red-teaming/custom_task/
- S https://strandsagents.com/docs/user-guide/evals-sdk/red-teaming/evaluators/
- S https://strandsagents.com/docs/user-guide/evals-sdk/red-teaming/quickstart/
- S https://strandsagents.com/docs/user-guide/evals-sdk/red-teaming/reading_the_report/
- S https://strandsagents.com/docs/user-guide/evals-sdk/red-teaming/strategies/
- S https://strandsagents.com/docs/user-guide/evals-sdk/simulators/
- S https://strandsagents.com/docs/user-guide/evals-sdk/simulators/customize_user_simulation/
- S https://strandsagents.com/docs/user-guide/evals-sdk/simulators/tool_simulation/
- S https://strandsagents.com/docs/user-guide/evals-sdk/simulators/user_simulation/
- S https://strandsagents.com/docs/user-guide/evals-sdk/topic_planning/

### docs/user-guide/harness (21)

- F https://strandsagents.com/docs/user-guide/harness/
- F https://strandsagents.com/docs/user-guide/harness/composing-with-sdk/
- F https://strandsagents.com/docs/user-guide/harness/configure/background-tasks/
- F https://strandsagents.com/docs/user-guide/harness/configure/checkpoints-and-memory/
- F https://strandsagents.com/docs/user-guide/harness/configure/context-and-caching/
- F https://strandsagents.com/docs/user-guide/harness/configure/interventions/
- F https://strandsagents.com/docs/user-guide/harness/configure/mcp-servers/
- F https://strandsagents.com/docs/user-guide/harness/configure/memory/
- F https://strandsagents.com/docs/user-guide/harness/configure/model/
- F https://strandsagents.com/docs/user-guide/harness/configure/sessions/
- F https://strandsagents.com/docs/user-guide/harness/configure/skills/
- F https://strandsagents.com/docs/user-guide/harness/configure/subagents/
- F https://strandsagents.com/docs/user-guide/harness/configure/tools-and-instructions/
- F https://strandsagents.com/docs/user-guide/harness/production/
- F https://strandsagents.com/docs/user-guide/harness/quickstart/
- F https://strandsagents.com/docs/user-guide/harness/reference/configuration/
- F https://strandsagents.com/docs/user-guide/harness/tools/programmatic-tool-calling/
- F https://strandsagents.com/docs/user-guide/harness/tools/shell-and-files/
- F https://strandsagents.com/docs/user-guide/harness/tools/todos-and-environment/
- F https://strandsagents.com/docs/user-guide/harness/tools/web-access/
- F https://strandsagents.com/docs/user-guide/harness/versioning/

### docs/user-guide/migrate (4)

- F https://strandsagents.com/docs/user-guide/migrate/choosing-an-agent-foundation/
- S https://strandsagents.com/docs/user-guide/migrate/langgraph/
- S https://strandsagents.com/docs/user-guide/migrate/openai/
- S https://strandsagents.com/docs/user-guide/migrate/strands-agents-tools/

### docs/user-guide/sdk (163)

- F https://strandsagents.com/docs/user-guide/sdk/
- F https://strandsagents.com/docs/user-guide/sdk/agents/
- F https://strandsagents.com/docs/user-guide/sdk/agents/agent-loop/
- F https://strandsagents.com/docs/user-guide/sdk/agents/approve-before-acting/
- S https://strandsagents.com/docs/user-guide/sdk/agents/conversation-management/
- F https://strandsagents.com/docs/user-guide/sdk/agents/hooks-events/
- F https://strandsagents.com/docs/user-guide/sdk/agents/hooks/
- F https://strandsagents.com/docs/user-guide/sdk/agents/interventions/
- F https://strandsagents.com/docs/user-guide/sdk/agents/interventions/cedar-authorization/
- S https://strandsagents.com/docs/user-guide/sdk/agents/interventions/dogwood-authorization/
- F https://strandsagents.com/docs/user-guide/sdk/agents/interventions/human-in-the-loop/
- F https://strandsagents.com/docs/user-guide/sdk/agents/interventions/steering/
- F https://strandsagents.com/docs/user-guide/sdk/agents/lifecycle-controls/
- F https://strandsagents.com/docs/user-guide/sdk/agents/middleware/
- S https://strandsagents.com/docs/user-guide/sdk/agents/prompts/
- F https://strandsagents.com/docs/user-guide/sdk/agents/retry-strategies/
- F https://strandsagents.com/docs/user-guide/sdk/agents/session-management/
- F https://strandsagents.com/docs/user-guide/sdk/agents/snapshots/
- F https://strandsagents.com/docs/user-guide/sdk/agents/state/
- S https://strandsagents.com/docs/user-guide/sdk/agents/structured-output-behavior/
- F https://strandsagents.com/docs/user-guide/sdk/agents/structured-output/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/agent/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/content/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/events/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/hooks/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/interrupts/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/io/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/models/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/models/bedrock/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/models/google/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/models/openai/live/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/models/openai/realtime/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/observability/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/quickstart/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/session-management/
- S https://strandsagents.com/docs/user-guide/sdk/bidi/tools/
- F https://strandsagents.com/docs/user-guide/sdk/context-management/
- S https://strandsagents.com/docs/user-guide/sdk/context-management/built-in-modes/
- S https://strandsagents.com/docs/user-guide/sdk/context-management/context-estimation/
- S https://strandsagents.com/docs/user-guide/sdk/context-management/custom-strategies/
- S https://strandsagents.com/docs/user-guide/sdk/context-management/presets/
- S https://strandsagents.com/docs/user-guide/sdk/decision-models/
- S https://strandsagents.com/docs/user-guide/sdk/decision-models/agents/
- S https://strandsagents.com/docs/user-guide/sdk/decision-models/models/
- S https://strandsagents.com/docs/user-guide/sdk/decision-models/models/decisions-api/
- S https://strandsagents.com/docs/user-guide/sdk/decision-models/models/llm/
- S https://strandsagents.com/docs/user-guide/sdk/decision-models/models/sagemaker/
- S https://strandsagents.com/docs/user-guide/sdk/decision-models/models/typesafe/
- S https://strandsagents.com/docs/user-guide/sdk/decision-models/observability/
- S https://strandsagents.com/docs/user-guide/sdk/decision-models/questions/
- S https://strandsagents.com/docs/user-guide/sdk/decision-models/quickstart/
- F https://strandsagents.com/docs/user-guide/sdk/deploy/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_amazon_ec2/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_amazon_eks/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_aws_apprunner/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_aws_fargate/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_aws_lambda/
- F https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_bedrock_agentcore/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_bedrock_agentcore/python/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_bedrock_agentcore/typescript/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_docker/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_docker/python/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_docker/typescript/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_kubernetes/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_to_terraform/
- S https://strandsagents.com/docs/user-guide/sdk/deploy/deploy_with_nx_plugin_for_aws/
- F https://strandsagents.com/docs/user-guide/sdk/deploy/operating-agents-in-production/
- F https://strandsagents.com/docs/user-guide/sdk/experimental/agent-config/
- F https://strandsagents.com/docs/user-guide/sdk/interrupts-multi-agent/
- F https://strandsagents.com/docs/user-guide/sdk/interrupts/
- S https://strandsagents.com/docs/user-guide/sdk/memory/bedrock-knowledge-base/
- S https://strandsagents.com/docs/user-guide/sdk/memory/file-memory-store/
- S https://strandsagents.com/docs/user-guide/sdk/memory/managing-memory/
- S https://strandsagents.com/docs/user-guide/sdk/memory/overview/
- S https://strandsagents.com/docs/user-guide/sdk/memory/test-memory-store/
- F https://strandsagents.com/docs/user-guide/sdk/model-providers/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/amazon-bedrock-prompt-caching/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/amazon-bedrock/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/amazon-nova/
- F https://strandsagents.com/docs/user-guide/sdk/model-providers/anthropic/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/custom_model_provider/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/google/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/litellm/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/llamaapi/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/llamacpp/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/mistral/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/model-routing/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/ollama/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/openai-responses/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/openai/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/prompt-caching/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/sagemaker/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/vercel/
- S https://strandsagents.com/docs/user-guide/sdk/model-providers/writer/
- S https://strandsagents.com/docs/user-guide/sdk/multi-agent/a2a-server-configuration/
- F https://strandsagents.com/docs/user-guide/sdk/multi-agent/agent-to-agent/
- F https://strandsagents.com/docs/user-guide/sdk/multi-agent/agents-as-tools/
- S https://strandsagents.com/docs/user-guide/sdk/multi-agent/graph-components/
- F https://strandsagents.com/docs/user-guide/sdk/multi-agent/graph/
- F https://strandsagents.com/docs/user-guide/sdk/multi-agent/multi-agent-patterns/
- F https://strandsagents.com/docs/user-guide/sdk/multi-agent/swarm/
- F https://strandsagents.com/docs/user-guide/sdk/multi-agent/workflow/
- F https://strandsagents.com/docs/user-guide/sdk/observability-evaluation/
- F https://strandsagents.com/docs/user-guide/sdk/observability-evaluation/logs/
- F https://strandsagents.com/docs/user-guide/sdk/observability-evaluation/metrics/
- F https://strandsagents.com/docs/user-guide/sdk/observability-evaluation/observability/
- F https://strandsagents.com/docs/user-guide/sdk/observability-evaluation/traces/
- F https://strandsagents.com/docs/user-guide/sdk/plugins/
- S https://strandsagents.com/docs/user-guide/sdk/plugins/context-injector/
- S https://strandsagents.com/docs/user-guide/sdk/plugins/context-offloader/
- F https://strandsagents.com/docs/user-guide/sdk/plugins/custom-plugins/
- F https://strandsagents.com/docs/user-guide/sdk/plugins/genai-prices-estimator/
- F https://strandsagents.com/docs/user-guide/sdk/plugins/goal-loop/
- S https://strandsagents.com/docs/user-guide/sdk/plugins/skills/
- S https://strandsagents.com/docs/user-guide/sdk/plugins/todos/
- S https://strandsagents.com/docs/user-guide/sdk/quickstart/overview/
- S https://strandsagents.com/docs/user-guide/sdk/quickstart/python/
- S https://strandsagents.com/docs/user-guide/sdk/quickstart/rust/
- S https://strandsagents.com/docs/user-guide/sdk/quickstart/typescript/
- F https://strandsagents.com/docs/user-guide/sdk/safety-security/
- F https://strandsagents.com/docs/user-guide/sdk/safety-security/guardrails/
- S https://strandsagents.com/docs/user-guide/sdk/safety-security/pii-redaction/
- S https://strandsagents.com/docs/user-guide/sdk/safety-security/prompt-engineering/
- S https://strandsagents.com/docs/user-guide/sdk/safety-security/responsible-ai/
- F https://strandsagents.com/docs/user-guide/sdk/safety-security/trusted-message-history/
- F https://strandsagents.com/docs/user-guide/sdk/sandbox/
- F https://strandsagents.com/docs/user-guide/sdk/sandbox/available-sandboxes/
- F https://strandsagents.com/docs/user-guide/sdk/sandbox/custom-sandbox/
- F https://strandsagents.com/docs/user-guide/sdk/storage/
- S https://strandsagents.com/docs/user-guide/sdk/storage/search-strategies/
- S https://strandsagents.com/docs/user-guide/sdk/streaming/
- S https://strandsagents.com/docs/user-guide/sdk/streaming/async-iterators/
- S https://strandsagents.com/docs/user-guide/sdk/streaming/callback-handlers/
- S https://strandsagents.com/docs/user-guide/sdk/streaming/events/
- S https://strandsagents.com/docs/user-guide/sdk/streaming/streaming-to-the-browser-guide/
- F https://strandsagents.com/docs/user-guide/sdk/tools/
- F https://strandsagents.com/docs/user-guide/sdk/tools/background-tasks/
- S https://strandsagents.com/docs/user-guide/sdk/tools/custom-tools/
- F https://strandsagents.com/docs/user-guide/sdk/tools/executors/
- F https://strandsagents.com/docs/user-guide/sdk/tools/mcp-tools/
- S https://strandsagents.com/docs/user-guide/sdk/tools/mcp-transports/
- F https://strandsagents.com/docs/user-guide/sdk/tools/tool-results/
- F https://strandsagents.com/docs/user-guide/sdk/tools/using-tools/
- F https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/a2a-client/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/edit/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/file-editor/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/graph/
- F https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/handoff-to-user/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/http-request/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/mcp-router/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/notebook/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/python-repl/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/read/
- F https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/shell/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/sleep/
- F https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/stop/
- F https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/subagent/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/swarm/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/web-fetch/
- S https://strandsagents.com/docs/user-guide/sdk/tools/vended-tools/write/
- F https://strandsagents.com/docs/user-guide/sdk/versioning-and-support/

### docs/user-guide/shell (11)

- F https://strandsagents.com/docs/user-guide/shell/
- S https://strandsagents.com/docs/user-guide/shell/commands/
- S https://strandsagents.com/docs/user-guide/shell/configuration/
- F https://strandsagents.com/docs/user-guide/shell/how-it-works/
- S https://strandsagents.com/docs/user-guide/shell/inspecting-configuration/
- S https://strandsagents.com/docs/user-guide/shell/lua-scripting/
- S https://strandsagents.com/docs/user-guide/shell/mcp-server/
- S https://strandsagents.com/docs/user-guide/shell/quickstart/
- S https://strandsagents.com/docs/user-guide/shell/reference/
- F https://strandsagents.com/docs/user-guide/shell/security/
- S https://strandsagents.com/docs/user-guide/shell/shell-language/

### docs/user-guide/stash (32)

- S https://strandsagents.com/docs/user-guide/stash/capabilities/feedback-loops/
- S https://strandsagents.com/docs/user-guide/stash/capabilities/hydration/
- S https://strandsagents.com/docs/user-guide/stash/capabilities/local-memory/
- S https://strandsagents.com/docs/user-guide/stash/capabilities/managed-workspace/
- S https://strandsagents.com/docs/user-guide/stash/capabilities/one-interface/
- S https://strandsagents.com/docs/user-guide/stash/capabilities/progressive-disclosure/
- S https://strandsagents.com/docs/user-guide/stash/guides/attachment-modes/
- S https://strandsagents.com/docs/user-guide/stash/guides/connect-sources/
- S https://strandsagents.com/docs/user-guide/stash/guides/mount/
- S https://strandsagents.com/docs/user-guide/stash/guides/observe/
- S https://strandsagents.com/docs/user-guide/stash/guides/security/
- S https://strandsagents.com/docs/user-guide/stash/guides/troubleshoot/
- S https://strandsagents.com/docs/user-guide/stash/guides/usage-analytics/
- F https://strandsagents.com/docs/user-guide/stash/how-it-works/
- S https://strandsagents.com/docs/user-guide/stash/integrations/agentcore-runtime/
- S https://strandsagents.com/docs/user-guide/stash/integrations/box/
- F https://strandsagents.com/docs/user-guide/stash/integrations/claude-code/
- S https://strandsagents.com/docs/user-guide/stash/integrations/codex/
- F https://strandsagents.com/docs/user-guide/stash/integrations/harnesses/
- S https://strandsagents.com/docs/user-guide/stash/integrations/kiro/
- S https://strandsagents.com/docs/user-guide/stash/integrations/local-store/
- S https://strandsagents.com/docs/user-guide/stash/integrations/strands-agents/
- F https://strandsagents.com/docs/user-guide/stash/overview/
- S https://strandsagents.com/docs/user-guide/stash/quickstart/
- S https://strandsagents.com/docs/user-guide/stash/reference/cli/
- S https://strandsagents.com/docs/user-guide/stash/reference/configuration/
- S https://strandsagents.com/docs/user-guide/stash/reference/plugin-protocol/
- S https://strandsagents.com/docs/user-guide/stash/sources/agentcore-memory/
- S https://strandsagents.com/docs/user-guide/stash/sources/gateway/
- S https://strandsagents.com/docs/user-guide/stash/sources/mcp/
- S https://strandsagents.com/docs/user-guide/stash/sources/plugin/
- S https://strandsagents.com/docs/user-guide/stash/sources/write-a-plugin/

### examples (12)

- S (HTML) https://strandsagents.com/examples/
- S https://strandsagents.com/examples/python/agentcore-multi-agent/a2a-orchestration/
- S https://strandsagents.com/examples/python/dynamic-ui/
- S https://strandsagents.com/examples/python/fastapi-strands-production-starter/
- F https://strandsagents.com/examples/python/human-in-the-loop-approval-agent/
- S https://strandsagents.com/examples/python/red-teaming/
- S https://strandsagents.com/examples/python/self-improving-agents/
- S https://strandsagents.com/examples/python/software-engineering/lambda-error-analysis-agent/
- S https://strandsagents.com/examples/python/steering/library-book-renewal-agent/
- S https://strandsagents.com/examples/typescript/dynamic-ui/
- S https://strandsagents.com/examples/typescript/express-chatbot/
- S https://strandsagents.com/examples/typescript/nextjs-vercel-adapter/

### faq (1)

- F https://strandsagents.com/faq/

### integrations (1)

- S (HTML) https://strandsagents.com/integrations/

### API reference read (5)

- F https://strandsagents.com/docs/api/python/
- F https://strandsagents.com/docs/api/typescript/
- F https://strandsagents.com/docs/api/rust/
- F https://strandsagents.com/docs/api/python/strands.interrupt/
- F https://strandsagents.com/docs/api/python/strands.session.snapshot_session_manager/

### Blog posts read (2)

- F https://strandsagents.com/blog/introducing-strands-factory/
- F https://strandsagents.com/blog/we-ran-94000-trials-to-measure-the-cost-of-harness-choice/

### Not read

- 577 other API reference pages under https://strandsagents.com/docs/api/ (auto-generated per class; see above).
- 43 other blog posts under https://strandsagents.com/blog/ and 255 changelog entries under https://strandsagents.com/changelog/ (not documentation).
