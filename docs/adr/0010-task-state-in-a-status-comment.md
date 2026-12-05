# Task state lives in lightsout and one status comment, not labels

A Task's state (ADR 0005) is kept in lightsout's own record, `~/.lightsout/tasks/<target>/<task id>.json`, together with the agent session, worktree, branch and what the Task is waiting for. It shows on the ticket as one status comment that lightsout edits in place. On GitHub that comment is edited by its id through `gh api`, not `--edit-last`, which would edit whatever lightsout posted last, such as a question. On Azure Boards, where `az` can't edit a comment, a new one is added on each change. Labels would be the obvious way to show state, but a Target never holds lightsout's files, dependencies or labels.

Every comment lightsout writes ends with the marker `<!-- lightsout -->`. It posts under the user's own account, so the marker is how it tells its own comments from a person's. A reply is any comment after lightsout's latest question or plan that has no marker. Every intake can also be answered from the command line, with `lightsout resume <target> <task id> --reply "<text>"`, so text and file Tasks can wait too.

Nothing pushes replies to lightsout. `lightsout watch <target>` checks the waiting Tasks every few minutes and resumes any that have a reply. It runs in a terminal for now. A scheduled task or service can come later.

## Considered Options

- **Labels per state**: rejected, because they put lightsout's labels in the Target.
- **A webhook or GitHub Action** that triggers on a reply: rejected for now, because it needs a public endpoint or factory files in the Target. Polling a handful of waiting Tasks is cheap.
- **The agent waits inside one long session**: rejected, because a session that blocks for hours or days holds a process and loses everything on a restart. Resuming a saved session (`claude -p --resume`) survives both.
