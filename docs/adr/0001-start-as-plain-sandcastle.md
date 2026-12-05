# A thin factory on Sandcastle, kept out of the repos it works on

lightsout began as a plan for a standalone autonomous ticket-to-delivery tool. Sandcastle (`@ai-hero/sandcastle`) already provides the sandbox, the Claude Code agent on a subscription token, the iteration loop with caps and a completion signal, branch-based delivery, and GitHub Issues intake. So lightsout is a thin script, `factory/main.ts`, on top of Sandcastle's sequential-reviewer pattern. It adds only what Sandcastle lacks: a Gate run by the harness, draft-PR Delivery and an Assumption log. Further gaps get built only when they hurt; the `ticket` Ask channel is the expected first one.

The factory runs from lightsout and points at a target repo by path (`createSandbox({ cwd })`). Prompts, the Dockerfile, secrets and logs all stay in lightsout. A target repo receives only what the factory delivers: branches, draft PRs, and comments or labels on its issues. The one local trace is an entry in the target's `.git/info/exclude`, which hides Sandcastle's worktrees and is never committed.

## Considered Options

- **Standalone tool wrapping `claude -p`**: rejected, because it rebuilds what Sandcastle already does.
- **`sandcastle init` inside each target repo** (Sandcastle's default): tried in bonkers on 2026-12-04 and reverted the same day. It mixes factory code, dependencies and labels into the projects the factory serves.
