# Agents run on the host in a git worktree, without Docker

lightsout runs each Task's agent directly on the host, in a git worktree of the Target. Docker is not used. A work run in a Docker sandbox took down the Docker VM on a 16 GB laptop three minutes in, and capping memory and CPU didn't help (see `docs/research/2026-12-work-factory-first-hand.md`). A worktree still gives each Task its own branch and files, so lightsout can run more than one Task without them clashing, and the Target's own checkout stays untouched.

This changes what "outside the agent's reach" means for the Gate (ADR 0006). There is no wall now, only ordering and separate processes:

- the Gate runs in lightsout's own process after the agent process has exited. lightsout kills the agent's process tree only when the call hits its timeout, so a process the agent started and left running can outlive the call and still be running during the Gate (killing leftovers before the Gate is a separate, open change);
- sealed tests are copied into the worktree only after the agent exits, and are checked by hash;
- lightsout, not the agent, pushes and opens the PR.

The agent runs as the user, so it can still read anything the user can read, including the sealed tests if it finds them. That is an accepted risk for now. The Fusion incident shows a same-user agent will use what it can reach. The upgrade path is a sandbox such as Sandcastle's `bwrap()` under WSL2 (ADR 0009), a process sandbox with no daemon or image. It needs the Target on the Linux filesystem, so it fits personal Targets more easily than work ones.

## Considered Options

- **Docker** (ADR 0001's assumption): rejected, because it ran out of memory on the work machine.
- **Docker with memory caps**: rejected, because a 5 GB cap on the agent and 1.5 GB on docker-in-docker still lost the VM.
- **A `bwrap()` sandbox in WSL2 from the start**: deferred, because work Targets live on the Windows filesystem and run e2e through Windows tooling.
