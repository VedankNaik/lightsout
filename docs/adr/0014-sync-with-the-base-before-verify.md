# Sync a Task with its base before verify

At the start of `verify`, lightsout fetches and merges the Target's current base into the Task branch, so the Gate and sealed tests run on the code that will actually land. Merging a Task's PR then means what ADRs 0006 and 0012 promise: what the checks passed is what merges.

On 2026-12-12 the scheduled keepr watch ran tickets whose work overlapped while other Tasks merged. Three Tasks (#4, #6, #7) shipped on a base that had moved since their intake. Their PRs conflicted or were held for "removed tests" that were really files the base had gained, and each was merged into the base by hand. One of the conflicts was a real interaction (a last-run marker against per-Project drafting failures) that neither Task's checks had seen. Recorded as lightsout #68.

## The decision

- **When**: first thing in `verify`. If the base moves again before `ship`, the Task goes back to `verify`. After 2 re-syncs it ships with auto-merge held: "base kept moving during verify".
- **How**: merge, not rebase. One conflict point, the commits the Gate saw stay as they were, the agent's resumed session still matches its own commits, and nothing is ever force-pushed.
- **Conflicts**: the agent resolves them in a repair round. It resumes its session with the conflicting files and the instruction to keep both sides' intent, and the round counts against `caps.repairRounds`. Unresolved conflicts stop the Task with a clear reason. Auto-merge (ADR 0012) still applies once the Gate and sealed tests pass, and the PR body lists the files that were resolved.
- **The merge hold** diffs from the base commit recorded at the last sync, not from the moving `origin/<base>` ref.
- **All delivery modes** sync. A Target with no `origin` syncs with its local base branch, as `baseRef` already does.
- **A failed fetch** doesn't stop the Task. It verifies against the base it has, says "not synced with the base: <error>" in the PR body, and auto-merge is held.
- **No new Task state** (ADR 0005): the sync is part of `verify`. The progress log shows a line for it ("verify: synced with main (2 commits)", "resolved conflicts in …").

## Considered Options

- **Rebase onto the base**: rejected. The agent commits in small steps, so conflicts could stop the rebase at several commits. The replayed commits are never tested. Its resumed session would know commits that no longer exist. And a re-sync after the PR exists would need a force-push. Both repos merge PRs with merge commits anyway, so linear history buys nothing.
- **Sync only just before ship, without re-running the checks**: rejected. It merges combined code nobody tested, which is the problem this fixes.
- **Stop on any conflict and leave it to a person**: rejected. Two of the three hand-merges on 2026-12-12 were plain unions, and the agent has the session context to handle the third kind. The Gate and both Tasks' sealed tests check the result.
- **Hold every PR whose conflicts the agent resolved**: rejected. It would bring back manual merging for the most common case. Listing the resolved files keeps them visible.
- **A separate `sync` state**: rejected. Syncing is part of checking what lands, and a separate state adds status-comment and ping noise for a step that is usually instant.
