# Final Gate and sealed run in a fresh checkout

After the Gate and sealed tests pass in the agent's worktree (with their repair rounds), lightsout checks out the committed `HEAD` into a temporary detached worktree, runs `target.setup`, the Gate and the sealed tests there, and that run decides whether the Task ships. Recorded as lightsout #69; the trigger was keepr #9, which passed on gitignored fixtures the PR did not contain.

- **Detached and temporary**: no branch, so the shared `.git/config` is untouched; removed afterwards, pass or fail.
- **One repair round** if the fresh run fails: the prompt carries the output and the ignored or untracked files that are in the worktree but not in the commit (minus what setup and the checks produce, so `node_modules` is not listed). Still failing: the Task stops, naming those files.
- **Cost**: setup runs again. Accepted; it is the only check no ignored or untracked file can fool.
- The PR body says the checks passed in a clean checkout.
