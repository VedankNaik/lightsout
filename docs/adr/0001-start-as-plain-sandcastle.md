# Start as plain Sandcastle, build only the gaps

lightsout began as a plan for a standalone autonomous ticket-to-delivery tool. Sandcastle (`@ai-hero/sandcastle`) already provides the sandbox, the Claude Code agent on a subscription token, the iteration loop with caps and a completion signal, branch-based delivery, structured output and GitHub Issues intake. So lightsout starts as Sandcastle used directly in a real repo, through `sandcastle init` and the `sequential-reviewer` template. Only the gaps that hurt in practice get built, as a small package of Sandcastle add-ons. The `ticket` Ask channel (comment, pause, resume through a sweep) is the expected first one, because Sandcastle has no notion of asking a human.

## Considered Options

- **Standalone tool wrapping `claude -p`**: rejected, because it rebuilds what Sandcastle already does.
- **Standalone tool using Sandcastle as a library**: rejected for now. A separate CLI and state store aren't justified until the add-ons outgrow a `main.ts`.
