# An optional command after a merge; a failure pauses pickup

A Target can set `afterMerge`, a shell command read from the Target file only. lightsout runs it once, in the Target's path, after it merges a PR itself, with `LIGHTSOUT_MERGE_COMMIT` and `LIGHTSOUT_PR_URL` in its environment. The result is recorded on the Task. A failure pings every channel of the Target and pauses pickup for it until a person runs `lightsout resume-pickup <target>`.

lightsout never reverts: the base may be broken by something other than this Task, and a revert is the person's call. Deploys, previews and rollback stay with the platform.

## Considered Options

- **Only record and ping**: rejected, because `watch` would keep stacking new merges on a base that may be broken.
- **Pause every Task, not just pickup**: rejected; resumed and retried Tasks are work a person already asked for.
