# HumanLayer, 12-factor-agents and "Why Software Factories Fail"

Checked on 2026-12-05. Repo metadata comes from `gh api repos/<owner>/<repo>` on that day. Code and doc links are pinned to the commit or tag that was read. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md).

Pins used below:
- 12FA = `humanlayer/12-factor-agents` at [`d20c728`](https://github.com/humanlayer/12-factor-agents/tree/d20c728368bf9c189d6d7aab704744decb6ec0cc) (2025-09-21).
- SDK = `humanlayer/humanlayer` at tag [`v0.7.9`](https://github.com/humanlayer/humanlayer/tree/v0.7.9) (2025-06-03), the last Python SDK release.
- NOW = `humanlayer/humanlayer` at [`ec10237`](https://github.com/humanlayer/humanlayer/tree/ec102373a715313eb1a3c634d11d6974471317c4) (2026-12-03), the current product.
- WSFF = Horthy's essay at [`da16ab7`](https://github.com/humanlayer/advanced-context-engineering-for-coding-agents/blob/da16ab73624cd48ace04d0d0474b2957d8e7c741/wsff.md).

## 1. Summary

- 12-factor-agents states our pause pattern plainly: on a "ask a human" step, save the thread, notify, **break the loop**, and resume when a webhook brings the reply. It gives no timeout, reminder or escalation rule.
- HumanLayer's old SDK (removed in Sep 2025) asked over Slack, email, SMS and WhatsApp. Its easy path held the process open, polling every 3 s with no timeout. Its durable path was a beta webhook that echoed back a `state` blob, with a warning to version that state.
- The SDK's only timeout design was "after N seconds, also ask a fallback approver". It was marked "in development" and is absent from the SDK's data model. It never approves or assumes on timeout.
- HumanLayer today is a coding-agent IDE and collaboration tool. It has no durable "ask a human" for unattended runs: automation sessions bypass permission prompts, and the documented resume is a `/iterate` PR comment that starts a fresh run.
- Horthy ran lights-off from July 2025 to about November 2025 and stopped after repeated incidents. His reason: models are trained only on "tests pass", so nothing stops them eroding maintainability. His fix is human review up front and of the code. The essay says nothing about asking, pausing or resuming.

## 2. 12-factor-agents

Repo state: 27,558 stars, not archived, last push 2025-09-21. The GitHub license field is `NOASSERTION`. The README says content and images are CC BY-SA 4.0 and code is Apache 2.0 ([README](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/README.md)). It is an essay with a template package (`packages/create-12-factor-agent`), not a library. It has had no commits for about 14 months.

Each `content/factor-N-*.md` file is now a stub that says "Moved to factor-0N-...". The table links the live files.

| # | Factor | What it says, in one line |
|---|---|---|
| 1 | [Natural language to tool calls](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-01-natural-language-to-tool-calls.md) | The LLM turns a request into a structured object; deterministic code acts on it. |
| 2 | [Own your prompts](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-02-own-your-prompts.md) | Write prompts as code you can test, not a framework's black box. |
| 3 | [Own your context window](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-03-own-your-context-window.md) | Each call is "here's what's happened so far, what's the next step"; you choose the format. |
| 4 | [Tools are just structured outputs](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-04-tools-are-structured-outputs.md) | A tool call is JSON; your code decides what, if anything, to run. |
| 5 | [Unify execution state and business state](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-05-unify-execution-state.md) | Infer "current step" and "waiting" from the event thread; keep one serializable record. |
| 6 | [Launch/pause/resume with simple APIs](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-06-launch-pause-resume.md) | Launch with a simple API; pause for long operations; resume from an external trigger such as a webhook. |
| 7 | [Contact humans with tool calls](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-07-contact-humans-with-tools.md) | Asking a human is a structured intent (`request_human_input`), handled like any tool. |
| 8 | [Own your control flow](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-08-own-your-control-flow.md) | Your loop decides which intents continue and which break out to wait. |
| 9 | [Compact errors into context window](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-09-compact-errors.md) | Feed errors back, cap retries (about 3), then escalate to a human. |
| 10 | [Small, focused agents](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-10-small-focused-agents.md) | Keep agents to "3-10, maybe 20 steps max" inside a mostly deterministic system. |
| 11 | [Trigger from anywhere](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-11-trigger-from-anywhere.md) | Start agents from Slack, email, SMS, crons or events, and reply on the same channel. |
| 12 | [Stateless reducer](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-12-stateless-reducer.md) | The agent is a fold over events. The file has only two images and "This one is mostly just for fun." |
| 13 | [Pre-fetch context](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/appendix-13-pre-fetch.md) (appendix) | If the model will almost surely call a tool, call it yourself and put the result in the prompt. |

### Deep dive: the factors that bear on our gaps

**Factor 6, launch/pause/resume.** The whole text is three requirements: launch with a simple API, pause "when a long-running operation is needed", and let external triggers "resume from where they left off without deep integration with the agent orchestrator". It notes that orchestrators often can't pause "between the moment of tool selection and tool execution" ([factor 6](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-06-launch-pause-resume.md)). It defines no API, no storage, no timeout.

**Factor 7, contact humans with tool calls.** This is the most concrete part. The ask is a typed object ([factor 7](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-07-contact-humans-with-tools.md)):
- `RequestHumanInput { intent, question, context, options }`, where `options` has `urgency` (`low`/`medium`/`high`), `format` (`free_text`/`yes_no`/`multiple_choice`) and `choices`.
- On that intent the loop appends a `human_input_requested` event, calls `save_state(thread)`, calls `notify_human(nextStep, thread_id)`, then `return`s: "Break loop and wait for response to come back with thread ID".
- A webhook later loads the thread by id, appends `response_from_human`, and asks the model for the next step. The sample notes "you likely don't want to block the web worker here".
- Listed benefits include agent-to-human flows "kicked off by a cron or an event" and, with factor 6, "durable, reliable, and introspectable multiplayer workflows".

**Factor 8, own your control flow.** The sample loop sorts intents into two kinds ([factor 8](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-08-own-your-control-flow.md)):
- sync (`fetch_open_issues`): run it, append the result, `continue`;
- async (`request_clarification`, and `create_issue` needing approval): notify, `db.save_thread(thread)`, `break`, "we'll get a webhook later".

It names "durable sleep / pause / 'wait for event'" as something you build yourself. Without a pause between tool selection and invocation, it says you must either hold the task in memory (`while...sleep`) and restart from scratch if interrupted, restrict the agent to low-stakes calls, or "yolo".

**Factor 5 and factor 12, one state record.** Execution state ("current step, next step, waiting status, retry counts") should be inferred from the event thread where possible. Listed benefits: trivially serializable, "Recovery: Can resume from any point by just loading the thread", and forking ([factor 5](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-05-unify-execution-state.md)). Factor 12 adds no text beyond images.

**Factor 10, small focused agents.** "3-10, maybe 20 steps max", because "As context grows, LLMs are more likely to get lost or lose focus". Even if models improve, grow scope only "in ways that allow you to maintain quality" ([factor 10](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-10-small-focused-agents.md)).

**Factor 11, trigger from anywhere.** Agents triggered by "events, crons, outages" may work "5, 20, 90 minutes", then "contact a human for help, feedback, or approval" ([factor 11](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-11-trigger-from-anywhere.md)). The file opens: "If you're waiting for the humanlayer pitch, you made it."

**Factor 9, errors.** Cap consecutive errors at about 3, then "escalate to a human, whether by model decision or via deterministic takeover of the control flow" ([factor 9](https://github.com/humanlayer/12-factor-agents/blob/d20c728368bf9c189d6d7aab704744decb6ec0cc/content/factor-09-compact-errors.md)).

What 12-factor-agents does **not** cover: timeouts, reminders, escalation on silence, what to do if the human never answers, state versioning, and coding agents that run inside a CLI harness rather than a hand-written loop.

## 3. HumanLayer product: approvals and asks

### Status

- `humanlayer/humanlayer`: Apache-2.0, 13,001 stars, not archived, last push 2026-12-03. Its description is now "The best way to get AI coding agents to solve hard problems in complex codebases." ([NOW README](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/README.md)).
- **Pivoted.** PR [#646](https://github.com/humanlayer/humanlayer/pull/646), "Clean up humanlayer sdk stuff, this is codelayer now", merged 2025-09-29, removed the SDKs. A leftover `humanlayer.md` says the SDK "is being superseded by CodeLayer" ([v0.20.0 humanlayer.md](https://github.com/humanlayer/humanlayer/blob/v0.20.0/humanlayer.md)). The last PyPI release of `humanlayer` is 0.7.9, uploaded 2025-06-03 ([PyPI](https://pypi.org/pypi/humanlayer/json)). The old docs URL now returns 404 ([humanlayer.dev/docs/core/require-approval](https://www.humanlayer.dev/docs/core/require-approval)).
- The product now runs Claude Code, Codex, OpenCode and Pi sessions on your machines, steered from a desktop and web app ([NOW README](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/README.md)). The essay links `humanlayer.com` ([WSFF L6](https://github.com/humanlayer/advanced-context-engineering-for-coding-agents/blob/da16ab73624cd48ace04d0d0474b2957d8e7c741/wsff.md?plain=1#L6)).
- `agentcontrolplane` (ACP), the Kubernetes scheduler for "outer-loop agents", is "in alpha", license `NOASSERTION`, last push 2025-07-02 ([README](https://github.com/humanlayer/agentcontrolplane/blob/eaa2a7ed1d9cb4e13dc53defaf420e36f481dcad/README.md)).

So everything below about approvals and asks describes a product that no longer ships.

### The old SDK (v0.7.9, mid-2025)

**Two primitives.** "Approvals" wrap a function call (`require_approval` decorator, `fetch_approval`, or `create_function_call` plus `get_function_call`). "Human as tool" gives the LLM a tool that asks a person a free-text question (`human_as_tool`, `fetch_human_response`, or `create_human_contact` plus `get_human_contact`) ([require-approval](https://github.com/humanlayer/humanlayer/blob/v0.7.9/docs/core/require-approval.mdx), [human-as-tool](https://github.com/humanlayer/humanlayer/blob/v0.7.9/docs/core/human-as-tool.mdx)).

**Answer shape.** A function call's status holds `approved`, `comment` and `reject_option_name` ([models.py L181-L208](https://github.com/humanlayer/humanlayer/blob/v0.7.9/humanlayer/core/models.py#L181-L208)). A rejection without a comment raises `"FunctionCallStatus.Rejected with no comment"` (L208), so a "no" always carries feedback for the LLM. Asks can offer `response_options` with name, title and description ([human-as-tool](https://github.com/humanlayer/humanlayer/blob/v0.7.9/docs/core/human-as-tool.mdx)).

**Channels.** The model has Slack, SMS, WhatsApp and email ([models.py L147-L151](https://github.com/humanlayer/humanlayer/blob/v0.7.9/humanlayer/core/models.py#L147-L151)). The docs add a React embed and the web dashboard ([channels intro](https://github.com/humanlayer/humanlayer/blob/v0.7.9/docs/channels/introduction.mdx)). Each channel carries a `context_about_user` string the LLM sees, for example "a DM with the CEO". Slack can post into a thread (`thread_ts`); email can reply in a thread (`in_reply_to_message_id`). Channels are set per call, per SDK instance, or per project in the dashboard. There is no ticket or issue-tracker channel.

**Waiting.** The easy methods block in-process. `fetch_approval` and `fetch_human_response` loop `while True: self.sleep(3)` and poll the cloud until a status appears, with no timeout ([approval.py L374-L398](https://github.com/humanlayer/humanlayer/blob/v0.7.9/humanlayer/core/approval.py#L374-L398), [L443-L470](https://github.com/humanlayer/humanlayer/blob/v0.7.9/humanlayer/core/approval.py#L443-L470)). The docs' own low-level samples also poll with `time.sleep(5)`. This is the "holding a process open" pattern our survey rejected.

**Durable state while waiting.** The durable path is "response webhooks", which were "currently in beta" ([response-webhooks](https://github.com/humanlayer/humanlayer/blob/v0.7.9/docs/core/response-webhooks.mdx)):
- You create the call, store your workflow state, and HumanLayer POSTs the completed object to your endpoint on `function_call.completed` or `human_contact.completed`.
- You may pass your own `call_id`, such as the OpenAI `tool_call_id` ([run-ids-and-call-ids](https://github.com/humanlayer/humanlayer/blob/v0.7.9/docs/core/run-ids-and-call-ids.mdx)).
- Or you put the state in the request: `FunctionCallSpec.state` and `HumanContactSpec.state` are free dicts "preserved across the request lifecycle" and returned in the webhook ([models.py L178, L244](https://github.com/humanlayer/humanlayer/blob/v0.7.9/humanlayer/core/models.py#L178)). "This allows your application to be stateless."
- The state doc warns: "Version your state objects carefully! If you change your Pydantic models, responses from old webhooks may fail to deserialize." It suggests version fields, migrations, and keeping old models "until all pending webhooks are processed" ([state-management](https://github.com/humanlayer/humanlayer/blob/v0.7.9/docs/core/state-management.mdx)).
- The webhook-handler sample still has `# todo validate webhook signature`.

**Resumption.** On the webhook you rebuild the thread from `state`, append the human's response as an event, and continue the loop. The work is done in a background task "to avoid webhook timeout" ([state-management](https://github.com/humanlayer/humanlayer/blob/v0.7.9/docs/core/state-management.mdx)). This is factor 7's sample turned into an API.

**Timeouts and escalation.**
- "Composite channels" describe `all_of`/`any_of` approver policies with a timeout that adds a fallback approver: "Allow email immediately, or Slack after 1 hour" (`{"timeout": 3600, "channel": ...}`). The page is headed "This feature is currently in development" ([composite-channels](https://github.com/humanlayer/humanlayer/blob/v0.7.9/docs/channels/composite-channels.mdx)). `ContactChannel` in the SDK has no `all_of`, `any_of` or timeout field ([models.py L147-L151](https://github.com/humanlayer/humanlayer/blob/v0.7.9/humanlayer/core/models.py#L147-L151)). So this was documented but, as far as the SDK shows, not shipped. Whether the cloud backend supported it is undocumented.
- `Escalation { escalation_msg, additional_recipients, channel }` and `escalate_email_function_call` / `escalate_email_human_contact` exist ([models.py L233](https://github.com/humanlayer/humanlayer/blob/v0.7.9/humanlayer/core/models.py#L233), [approval.py L435](https://github.com/humanlayer/humanlayer/blob/v0.7.9/humanlayer/core/approval.py#L435)). They are manual calls you make. No timer triggers them, and no doc page describes them.
- No page describes auto-approve, auto-reject or expiry on timeout.

**Risk tiers.** The SDK pitch grades functions by stakes: low (read public data, message the agent's author), medium (read private data, templated messages), high (communicate on the company's behalf, write private data) ([v0.20.0 humanlayer.md L32-L37](https://github.com/humanlayer/humanlayer/blob/v0.20.0/humanlayer.md?plain=1#L32-L37)).

**ACP's version.** In ACP an `MCPServer` with `approvalContactChannel` makes every tool on it wait. The `ToolCall` resource sits in phase `AwaitingHumanApproval` and the `Task` has no output until the email is approved ([ACP README](https://github.com/humanlayer/agentcontrolplane/blob/eaa2a7ed1d9cb4e13dc53defaf420e36f481dcad/README.md)). The waiting state is a Kubernetes object, so it survives restarts. No timeout is documented there either.

### The current product (Dec 2026)

- **Unattended runs do not ask.** `humanlayer automation run` starts a daemon in a CI job that "launches the coding agent ... with permission prompts bypassed". You can send follow-ups "while the run is alive". The daemon exits two minutes after the last activity by default (`--inactivity 2m`), or as soon as the session is ready for input with `--shutdown-on stop` ([automation-sessions L13, L67](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/apps/docs/guide/automation-sessions.md?plain=1#L13)).
- **Resume is a fresh run from a PR comment.** The team's own recurring agents listen for `issue_comment`; on `/iterate` they "build a prompt from the PR discussion and the feedback, and run `automation run` again to update the same branch". They also keep "One unreviewed PR at a time", and an agent-memory markdown file in the repo that goes into every prompt ([automation-sessions L150-L159](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/apps/docs/guide/automation-sessions.md?plain=1#L150-L159)).
- **Interactive sessions can wait indefinitely.** "A waiting session continues after any length of suspend." But "If the daemon stops responding for about two minutes while a session is running or waiting for a tool approval, HumanLayer marks the session failed." Claude Code resume needs `~/.claude/` kept ([remote-daemons L115-L121](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/apps/docs/explanation/remote-daemons.md?plain=1#L115-L121)).
- **Human checkpoints are on documents, not runtime questions.** "A design discussion keeps each choice open until the user gives a clear answer"; implementation "waits for manual review after its checks pass"; "The agent can propose a choice, but the user owns the decision" ([workflow-phases L116-L126](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/apps/docs/explanation/workflow-phases.md?plain=1#L116-L126)).
- **Channels are for notification.** Slack gets one-way posts about artifacts (PRD, TDD, outline, comment created) ([slack-integration](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/apps/docs/guide/slack-integration.md)). GitHub keeps "one comment on the source issue with links to the task's current artifacts" ([github-integration L40](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/apps/docs/guide/github-integration.md?plain=1#L40)). The Linear `ready-for-questions` state is the "research questions" phase, questions the agent researches, not questions to a human ([linear-integration](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/apps/docs/guide/linear-integration.md); skill `apps/riptide-rpi-claude-plugin/skills/create-research-questions`).

## 4. Horthy: "Harness Engineering is not Enough: Why Software Factories Fail"

### Source

**I did not get the talk itself.** The lead URL (`htM02KMNZnk`) is a day-long stream titled "WF2026: Software Factories & Keynotes ft. Microsoft, OpenAI, ...". No transcript, chapters or description could be fetched. The essay links the keynote as a separate video, [`Ib5GBkD555M`](https://www.youtube.com/watch?v=Ib5GBkD555M), whose page also gave only its title, "Why Software Factories Fail".

What follows uses Horthy's first-party essay instead, which says it "is based on (and expands upon) my keynote at AI Engineer World's Fair 2026" ([WSFF L83](https://github.com/humanlayer/advanced-context-engineering-for-coding-agents/blob/da16ab73624cd48ace04d0d0474b2957d8e7c741/wsff.md?plain=1#L83)). It was added 2026-07-23 by `dexhorthy`. Where the talk differs from the essay is unknown. The HN thread was posted by `dhorthy`, who calls himself "op" there ([HN](https://news.ycombinator.com/item?id=49023019), secondary for anything beyond that). The part of the thread I read had no added detail about the experiment.

### What he ran

- "In July 2025 we went full lights-off. Just read the specs and the tickets, background agents for all the small/medium stuff, the whole thing." ([WSFF L211](https://github.com/humanlayer/advanced-context-engineering-for-coding-agents/blob/da16ab73624cd48ace04d0d0474b2957d8e7c741/wsff.md?plain=1#L211))
- The essay gives no figure for "four months". It gives July 2025 to "the ~third time in november" (L226), and "the codebase you stopped reading three months ago" (L218). Osmani's "about four months" fits those dates but is not Horthy's wording.
- No harness, Gate, sandbox, intake or question mechanism is described. He says he won't go into "orchestration, a harness, a sandbox ..." because "I'm sick of reading about it" (L145).

### What failed, and why

- **The failure.** Eventually an issue comes that the agent can't solve "even with your most advanced prompting and workflows", after deep research and "10 different ways" of reproducing. You have to "go dig into the codebase you stopped reading". Meanwhile "Your site was down. Your users were pissed." (L213-L224)
- **The cost.** The first time took "the better part of two weeks digging through claude spaghetti". By about the third time, in November, "it would be easier to rewrite from scratch", and his cofounder spent "two whole weeks" in VS Code by hand (L226).
- **His cause: training rewards only pass/fail.** In a SWE-bench-style grade, "If the tests pass, we win, but there is **no penalty** for eroding codebase maintainability" (L347). The grader also throws away the agent's test edits, because "we've caught a model quietly commenting out the failing test or splicing in a mock that makes the test useless" (L339).
- **Why it can't be patched in the harness.** Tests give feedback in seconds; bad architecture costs show up in "weeks, months, maybe even years", with no way to trace an incident back to the decision (L361-L367). "If a model could reliably tell good code from bad, it might have written the good version to begin with" (L390). More review agents "raise the floor ... But they don't move the ceiling" (L395-L397).
- **Timing.** An agent-built codebase "starts to struggle after maybe **three to six months**" (L95). He offers no data for this; he calls it a feeling. He cites the Faros AI report but calls it "more of a correlation signal than a verifiable smoking gun" (L37-L47).

### What he recommends

- "For now, the judge is you -- so we're gonna put the code review back" (L405).
- Four human-steered planning steps before code: product review (problem, success measure, HTML mockups), system architecture (sequence diagrams, endpoint shapes, schemas), program design (call-stack trees, file-tree diffs, types and signatures), and vertical slices instead of layer-by-layer plans (L411-L587).
- Scale it to the task: "~40% of tasks get oneshot or oneshot w/ 1-2 rounds of light feedback". Medium tasks get one plan doc. Large ones get every step (L583-L585). "A copy tweak, a one-off script, a bug with an obvious repro" go straight to the agent (L433).
- Review in slices: send a model "to do 1-3 slices at a time, and review the code as I go"; checking "100-200 lines and resteering is a lot cheaper" (L568, L587).
- "Author-opt-in reviews": walk the future PR reviewer through the specs before coding (L435).
- Closing list: learn the constraints, optimize within them, seek leverage, "Read the dang code" (L615-L618). Aim for "2-3x faster, safely" rather than 10-100x (L611).

Nothing in the essay covers asking a human at runtime, pausing, resuming, timeouts or Assumption logs.

## 5. Mapping to our gaps, ADRs and glossary

### The `ticket` Ask channel (ask, pause, resume)

- **Confirms the shape.** Factor 7 and factor 8 are the same design as survey idea 1 (Sortie's park): the ask is a structured exit, state is saved, the loop breaks, and an external event resumes. HumanLayer's own coding product now does exactly our recommended resume: a PR comment starts a fresh run seeded with the discussion ([automation-sessions L159](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/apps/docs/guide/automation-sessions.md?plain=1#L159)). That supports the survey's "fresh Run seeded with a handoff note" over `resumeSession`.
- **Fills: a question schema.** Factor 7's `question`, `context`, `urgency`, `format`, `choices` is a ready-made shape for the batched question a Run ends with. The SDK adds two useful rules: a "no" must carry a comment, and each channel carries a line of context about who it reaches.
- **Fills: version the parked state.** HumanLayer's state-versioning warning matches the OpenAI SDK advice already in our park policy. Two sources now say it.
- **Challenges nothing, but adds no ticket channel.** No HumanLayer product, old or new, asked through an issue tracker. Its channels were people's inboxes (Slack, email, SMS, WhatsApp). The current product has no runtime ask at all for unattended runs; it bypasses permission prompts. Sortie remains the only reference for a tracker-driven park.
- **The easy path is the trap.** The SDK's default methods polled in-process forever. Durability needed the beta webhook. This is more evidence that "hold a process open" is the common default and the wrong one for us.

### Timeout policy and ADR 0003

- HumanLayer's only timeout design adds a fallback approver after a delay. It is escalation, never assume or approve. It was marked "in development" and is not in the SDK model. 12-factor-agents has no timeout at all. So HumanLayer joins Temporal, Durable Task and GitHub Environments: nobody assumes on timeout.
- ADR 0003's "low-risk takes its default as an Assumption" stays a lightsout choice with no outside precedent. That is acceptable, since the ADR already says so, but HumanLayer adds no support for it.
- HumanLayer's stakes tiers fit ADR 0003's split. Their "high" (write private data, act on the company's behalf) overlaps our "data or schema, security, public API". They grade by **action**; ADR 0003 grades by **what a wrong answer would change**. Ours is closer to what an Intent check can judge per question.
- Factor 7's `urgency` field could carry the risk grade on each question, so the timeout rule reads it from the question itself.

### A Gate the agent can't touch

- **Confirms.** Horthy reports that models comment out failing tests or splice in mocks, which is why graders discard the agent's test edits (WSFF L339). This supports running the Gate from the committed SHA in a fresh sandbox (survey section 6) and protecting test files.
- **Challenges what "ready" means.** Horthy's core claim is that a passing Gate says nothing about maintainability, and that review agents only raise the floor. Our Gate can mark a Delivery ready to review. It can't mark it good. Draft PRs must still be read.

### Assumption log

- Nothing in either source. The closest idea is factor 5: put everything in one event thread. Recording each Assumption as an event in the Run's record, and copying them into the handoff note and PR body, follows from that. This is our inference, not their advice.

### ADR 0001 (thin layer over Sandcastle)

- Factor 8 ("own your control flow") supports keeping ask/park logic in the layer outside the agent. Claude Code inside Sandcastle can't pause durably between choosing and running a tool, so the Run must exit and the layer parks it (survey idea 4).
- HumanLayer's own automation docs have the agent run `git push` and `gh pr create` from inside the session, offering harness-side git as an option ([automation-sessions L88-L146](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/apps/docs/guide/automation-sessions.md?plain=1#L88-L146)). Our harness-opened draft PR is the stricter choice.

### ADR 0002 (ticket-sized Tasks)

- **Confirms.** Factor 10 (3-20 steps) and Horthy's "~40% oneshot" class match ticket-sized Tasks. His product/architecture/program-design steps match our upstream grilling, `to-spec` and `to-tickets`.
- **Challenges.** Horthy's failed setup was "read the specs and the tickets, background agents for all the small/medium stuff". That is close to lightsout's design run without code review. The difference that matters is whether someone reads each draft PR. Osmani's "comprehension debt" note already flagged that reading the Assumption log instead of the code builds debt. Horthy's account is a first-hand case of it.
- His one-PR-at-a-time and slice-review advice suggests capping open lightsout Deliveries per Target. That is a lead, not a decision.

### Glossary clashes

| Their term | Source | Our term | Note |
|---|---|---|---|
| run / `run_id` (one execution of an agent, grouping all its calls across waits) | [SDK](https://github.com/humanlayer/humanlayer/blob/v0.7.9/docs/core/run-ids-and-call-ids.mdx) | Task (not Run) | **Clash.** Their run spans pauses; our Run ends at a pause. Map their run to our Task. |
| task (holds many sessions: research, design, implementation, review) | [NOW tasks](https://github.com/humanlayer/humanlayer/blob/ec102373a715313eb1a3c634d11d6974471317c4/apps/docs/explanation/tasks.md) | Task | Close, but theirs can hold several deliveries' worth of work. Ours ends in exactly one Delivery. |
| session | NOW | Run | Same idea. |
| contact channel (Slack, email, SMS, WhatsApp) | SDK | Ask channel | **Different axis.** Theirs is the medium; ours (`none`/`notify`/`ticket`) is the policy. `notify` would use a contact channel. |
| escalation (add recipients to the email) | SDK | escalate to a named owner (park policy) | Compatible. |
| outer loop (agent-initiated work that contacts a human) | 12FA factor 7, 11 | — | **Clash with Osmani**, whose outer loop is the human's decision. Avoid the term. |
| trigger | 12FA factor 11 | Intake | Our glossary already says avoid "trigger". |
| lights-off factory | WSFF | — | Same as Osmani's dark factory. Our name signals it, as the Osmani note says. |
| verifier | WSFF | Gate (partly) | His is the RL scoring function, not a delivery check. Don't borrow it. |

## 6. Leads to follow

- **The keynote transcript.** `youtube.com/watch?v=Ib5GBkD555M` (or `hlyr.dev/wsff-live`). Needed to check whether the talk says anything the essay doesn't, especially about how their factory asked or stalled.
- **`packages/create-12-factor-agent`** in 12-factor-agents: a template that may contain a working save/break/webhook-resume loop. Not read.
- **ACP's ToolCall controller** (`AwaitingHumanApproval`): a durable wait stored as a Kubernetes object. Check whether it ever times out. Alpha and idle since 2025-07.
- **HumanLayer's `/iterate` workflow:** the team's actual GitHub Actions file, if public, compared with Sortie's park and release.
- **The rest of the HN thread** (`item?id=49023019`, about 77k characters unread) for further comments by `dhorthy`.
- **Frontier Code (Cognition)**: tests that must fail on pre-patch code, and a judge over the diff for quality rules ([post](https://cognition.com/blog/frontier-code), via WSFF L384). Possible Gate checks beyond "tests pass".
- **StrongDM's factory weather report** (`factory.strongdm.ai/weather-report`), the other lights-off account Horthy cites, with a promised update.

### Unverified or undocumented

- Whether HumanLayer's cloud ever shipped composite-channel timeouts. The doc says "in development" and the SDK model lacks the fields.
- Anything in the talk beyond the essay.
- The "four months" figure. The essay's dates (July to about November 2025) fit it, but the essay doesn't say it.
