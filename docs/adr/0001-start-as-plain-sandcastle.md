# Sandcastle covers most of a factory; the gaps are asking, gating and assuming

The research question was what an unattended ticket-to-delivery "software factory" needs, and how much of it already exists. Sandcastle (`@ai-hero/sandcastle`) already provides:
- the sandbox;
- the Claude Code agent on a subscription token;
- an iteration loop with caps and a completion signal;
- branch-based delivery;
- GitHub Issues intake.

So lightsout is not planned as a standalone tool. The gaps that are genuinely missing from Sandcastle and from the other tools surveyed (see `docs/research/`) are:
- the `ticket` Ask channel: asking a human, pausing, and resuming on the reply;
- a Gate the agent cannot touch;
- an Assumption log;
- draft-PR Delivery opened by the harness.

Any future factory should be a thin layer adding those gaps on top of Sandcastle. It should run from its own repo and point at a Target by path (`createSandbox({ cwd })`), never adding files to the Target.

## Considered Options

- **Standalone tool wrapping `claude -p`**: rejected, because it rebuilds what Sandcastle already does.
- **`sandcastle init` inside each Target** (Sandcastle's default): rejected, because it mixes factory code, dependencies and labels into the projects the factory serves.

A prototype of the thin layer was written and then removed; this repo is for research. It is in git history at commit `2cbfe16`.

Superseded in part: ADR 0008 drops the sandbox, and ADR 0009 drops Sandcastle as the base. The gap analysis above still stands.
