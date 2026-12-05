# Build directly on git worktrees and `claude -p`, not on Sandcastle

lightsout creates its own git worktrees, under `~/.lightsout/worktrees/`, and runs Claude Code itself with `claude -p --output-format json`. It doesn't use Sandcastle. ADR 0001 chose Sandcastle mainly for its sandbox, and ADR 0008 then dropped the sandbox. What's left of Sandcastle for host runs is worktrees, starting the agent, caps, timeouts, logs and resume. Each of those is a few dozen lines on top of git and Claude Code's own flags.

Leaving it out also fixes three problems:
- Sandcastle keeps its worktrees inside the Target (`.sandcastle/worktrees/`), which breaks "a Target holds none of lightsout's files";
- its no-sandbox mode is untested on Windows;
- it's pre-1.0.

The agent call lives behind one small module. If a Target later needs a real sandbox (`bwrap()` under WSL2, or a cloud machine), that module can hand the run to Sandcastle for that Target only. Sandcastle's sandboxes are the one part that would be expensive to rebuild.

ADR 0001's research finding still stands: the factory gaps are asking, gating and assuming. Only its choice of base changes.

## Considered Options

- **Sandcastle with `noSandbox()`**: rejected for v1, because it adds a dependency and the in-Target worktree folder for features that are cheap to write.
- **Sandcastle for its future sandboxes**: deferred to the first Target that needs a sandbox.
