# Spec: sealed tests

Status: agreed 2026-12-06. Built from ADR 0006 (first layer) and ADR 0008.

## Goal

The Gate checks whether the work does what the Task asked, using tests the builder never saw, so the Gate doesn't depend on the builder's own tests.

## Config

`sealed` in the Target is optional. Without it, nothing changes.
- `sealed.run` is the command that runs the sealed test files, with `{files}` replaced by their paths. For example: `pnpm vitest run {files}`.
- `sealed.instructions` optionally tells the sealer where tests go and how they're written in this repo.

## Flow

```
intake → seal → build → verify (Gate, then sealed tests) → ship
```

- **seal**: lightsout makes a separate scratch worktree at the base ref, so the builder's worktree never holds the sealed tests. In it, a separate agent session (the sealer) writes acceptance tests for the Task only: what the Task asks for, in the repo's test style. It must not write any implementation. Its result lists the test files it wrote.
  - lightsout copies those files to `<run folder>/sealed/` with their relative paths and records each file's sha256 on the Task.
  - It runs `sealed.run` in the scratch worktree. The sealed tests must fail there, because the feature doesn't exist yet. If they pass, they test nothing, so the Task stops with that reason.
  - The scratch worktree is then removed.
- **build**: as now. The builder isn't told about the sealed tests, and they aren't in its worktree.
- **verify**: after the Gate passes, lightsout copies the sealed files into the worktree, checks every sha256, and runs `sealed.run`.
  - On a failure, the agent session is resumed with the failing output, but not the test source, for the Target's repair rounds. Then the Gate and the sealed tests run again.
  - If they still fail, the Task stops.
  - If they pass, lightsout commits them to the branch as "Add sealed acceptance tests", and the PR body gets a "Sealed tests" section listing them and their result.

## Known limit

The builder runs as the user (ADR 0008), so it could find the files in the run folder. It isn't told where they are, and changing them is caught by the hash check. Reading them can't be prevented without a sandbox.

## Tickets

1. The seal state: a scratch worktree, the sealer Run, files and hashes in the run folder, and the must-fail-on-base check. []
2. Sealed tests in verify: copy in, check hashes, run, repair rounds, commit them, and report in the PR body. [1]
