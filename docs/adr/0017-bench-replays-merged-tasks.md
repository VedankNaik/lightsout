# A bench replays merged Tasks against their original sealed tests

We change lightsout's prompts, Gate rules and models without knowing whether a change made it better or worse. The only signal is how the next real Tasks go, and by then several changes have landed at once. A merged Task already has everything needed to measure this: its issue text, the commit it started from and sealed tests that were written without seeing the code. `lightsout bench` replays those Tasks and reports a pass rate. It's an advisory report, run by hand (issue #104, `docs/research/2026-12-open-factory-spec.md`).

- **Suite**: `bench --init <target>` writes `targets/<name>.bench.json`. It's gitignored like the Target configs, so one Target's task text never reaches another repo. It takes Tasks that merged and have sealed tests. Each entry holds the issue text, the base commit and the sealed test files' contents and sha256. Running `--init` again appends newly merged Tasks and never changes an existing entry. Records from before this ADR hold a ref, not a commit, in `base`; for those the base is the parent of the "Add sealed acceptance tests" commit on the PR. From now on, intake saves the resolved commit as `baseSha`.
- **Isolation**: a replay runs in a clone that holds only the base commit, fetched from the Target's local repo with no network. A worktree would share `.git`, and the builder could read the merged fix with `git log --all`.
- **Pipeline**: a replay is an ordinary TaskRecord with `bench: true`, and `sealed` is filled in from the suite, driven by the existing `advance`. So it measures the real pipeline, not a copy of it. `bench` turns off the plan gate, answers every question as an Assumption (channel `none`), skips the base sync (the base is a fixed commit), and stops after verify, before ship: no push, PR or ticket comment. The setup, the build and its repair rounds, the Gate, the sealed tests in the fresh checkout (ADR 0015) and the private check (ADR 0006) are unchanged. The Target's `caps` apply. Clones are removed afterwards.
- **Outcome**: `pass` means the Gate, the sealed tests and the private check all passed. `fail` means one of them failed or a cap was hit; caps are lightsout's own behaviour. `error` is a stop for infrastructure reasons (usage limit, network, setup). It's retried as in #93 and #102, and left out of the pass rate.
- **Run**: one replay per Task by default, `--runs k` for repeats, one at a time, never from `watch`. Each result is stamped with the lightsout commit, the model (`--model` is the only override) and a hash of the Target config. Results go to `~/.lightsout/bench/<target>/<timestamp>.json`. The report compares with the previous bench, Task by Task (`pass (was fail)`, `(new)`). It gives the pass rate, cost and minutes over the Tasks both benches ran, so a growing suite can't shift the rate.

## Considered Options

- **Read the local records on every run**: rejected. The Task set would drift between runs, and deleting old Run folders would delete the benchmark.
- **Include unmerged Tasks**: rejected. A failure would not tell a worse lightsout apart from a Task that was never doable.
- **Replay in a worktree**: rejected, because the fix is in the shared `.git`.
- **A separate bench loop**: rejected. It would drift from `advance`, and the bench would measure something other than what runs.
- **An LLM judge for success** (Open Factory Spec benchmarks, Warp scorers): rejected for the same reason as in ADR 0006. The sealed tests already give pass or fail.
- **Gating lightsout's own PRs on the bench**: not now. It would cost about $5 and over 30 minutes per PR (median Task $0.44), and we don't yet know how noisy a single run is. Revisit after a few benches, possibly with issue #4's "not yet validated" status on the Open Factory Spec.

## Consequences

A suite file holds Target code context (task text, test contents) outside the Target, under the same gitignore as the Target configs. Old records need their PR's sealed commit to recover a base. A Task whose PR branch was deleted and whose commit can't be found is skipped by `--init`, with a reason. Because the bench reuses `advance`, every later change to the pipeline is measured by the bench automatically, and could also break it. Ticket 3's tests cover the `bench` branches in `advance`.
