# A plan gate before build, on by default

Superseded in part by ADR 0011: the plan gate is now opt-in.

Before writing code, the agent posts a short plan on the ticket and waits in the `waiting` Task state. A person approves it, or replies with changes. Any reply other than approval goes back as new instructions. The gate is on by default and can be skipped per Task for trivial tickets. Four independent sources put human judgment at the plan rather than only at the PR: Osmani's "lit factory", Neon, Mastra Factory and Factory Missions. Reviewing a short plan costs far less than reviewing the resulting diff, and catches wrong approaches before any compute is spent on them (see `docs/research/2026-12-synthesis.md`).

## Considered Options

- **Readiness check only** (the earlier design): rejected, because an automated check can't tell whether the approach is the one the owner wants.
- **Mandatory on every Task**: rejected, because it makes trivial tickets wait on a person and throws away the point of running unattended.
- **Auto-continue after a short wait** (loki-mode's 60 seconds): rejected, because a plan nobody read isn't a gate.
