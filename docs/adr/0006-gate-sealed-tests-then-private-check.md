# The Gate: sealed tests, then a private check, both outside the sandbox

The Gate has two layers, both run by lightsout outside the agent's sandbox:

1. **Sealed tests.** Before the build, a separate session writes acceptance tests from the Task alone, without seeing the code. They're locked by hash, partly held back, and must fail on the base and pass after the change (loki-mode). They test whether the work does what was asked.
2. **A private check.** A Target-specific program kept outside the repo and the sandbox, with no credentials. It returns accepted, repair or refused (zeroshot). It tests the project's own standards.

A Delivery can be marked ready only if both pass. No surveyed tool combines a sealed Gate with a sandbox. loki-mode and zeroshot have the strongest Gates but run the agent on the host as the same user. Fusion's recorded incident, an agent reading the daemon token and approving its own request, shows that a same-user agent will reach whatever it can read. So the Gate runs where the sandboxed agent can't reach it (see `docs/research/2026-12-synthesis.md`).

## Considered Options

- **The agent runs the tests and reports**: rejected, because a self-report is a claim, not a check.
- **Sealed tests only**: rejected, because they cover the Task's intent but not the project's standards.
- **Private check only**: rejected, because it covers standards but not whether the asked-for behaviour exists.
- **An LLM judge decides "done"** (Mastra, Warp): rejected, because it can't be enforced.

Amended by ADR 0008: with no sandbox, "outside the sandbox" means in lightsout's process, after the agent has exited.

Amended by lightsout #86: the private check is a command named in the Target file, run in the fresh checkout of ADR 0015; exit 0 accepted, 1 repair, 2 refused, anything else refused.
