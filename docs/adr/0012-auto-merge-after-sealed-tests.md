# Auto-merge per Target, only after sealed tests pass

Amended by ADR 0014: the Gate and sealed tests run after the Task branch is synced with its base, so what passed is what merges.

Amended: a Target's `hold` list names safety-critical files; a change to one holds the merge (`touches safety-critical files`).

Amended: the merge also waits for the PR's checks to pass (pending ones are re-read each `watch` round, up to 60 minutes after delivery); no checks at all merges only with the Target's `allowNoChecks`.

A Target can set `merge: true`. Then lightsout marks the draft PR ready and merges it itself, but only when the Gate passed and the Task's sealed tests ran and passed. A Task without sealed tests stays a draft PR for a person to review, even on a merging Target.

The user turned this on for `today`, a personal Target, on 2026-12-06. Work Targets stay review-only. Sealed tests are the check written without the builder's input (ADR 0006). Without them, the only evidence is the builder's own tests, and reviews of lightsout's PRs found real bugs in about half of them.

## Considered Options

- **Merge whenever the Gate passes**: rejected, because the Gate alone is the project's own checks plus the builder's tests.
- **Never merge, always review**: still the default, but it makes a person the bottleneck for every personal task.
