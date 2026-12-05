# First-hand: the work factory (Azure DevOps item to ready PR)

An unfinished attempt at a factory, started on 2026-12-04 inside one of the user's work repos, on branch `chore/factory-spec-check`, as `scripts/factory/` plus that repo's existing skills. It was never tested or used properly, so it is a set of leads, not evidence, and lightsout doesn't follow it. The one first-hand observation is the Docker crash below. Sources: that branch's scripts and commit messages, read only.

## What it does

`scripts/factory/run.sh <item-id> [--no-pr]`, one run at a time (lock directory):

1. **Intake.** Reads the Azure Boards work item with the repo's `ado-find.sh` (az CLI). Picks the branch in this order: a remote branch whose commits name `#<id>`, then a branch written in the item, then a new one from the kind and title.
2. **Worktree** per item, under `~/.prehoto-factory/worktrees/<id>`. It never resets a local branch, because that branch may hold the developer's commits.
3. **Builder.** Headless `claude -p --output-format json` runs the repo's `/dev` skill in factory mode (Sonnet, 200 turns, 3h timeout). Settings: `--dangerously-skip-permissions`; `git push` and `az` denied. The comment says the denies stop accidents only, not a determined agent. `/dev` writes the tests first and records a red "before" run.
4. **Ask.** If `/dev` hits a blocker, it ends with a `QUESTIONS:` block. Each question uses the form "question. Context: what was found. I would pick: default." The run then stops with status `questions`. It doesn't resume: the developer reads the answer file.
5. **Gate.** A fresh session (Opus) runs `/spec-check`. It is read-only and returns `PASS`, `VETO` or `BLOCKED` with file:line evidence. It checks:
   - every acceptance criterion has a test that observes it, plus code;
   - no change goes beyond what was asked;
   - no AC test was weakened after the before run.
   On a VETO the builder resumes its session to fix, and a second check follows. Two VETOs end the run.
   The pre-push hooks then run as their own step.
6. **Delivery.** The host script pushes, links the branch to the item, and opens a ready PR. The PR carries an AC table and the reviewer's verdict.
7. **Record.** Each run writes one line to `ledger.jsonl`: id, branch, state, cost in USD (summed from each call's JSON) and run folder. Run states: `ready`, `questions`, `veto`, `failed-setup`, `failed-install`, `failed-claude` (split by exit code: 124 for timeout, 137 for out of memory), `failed-dev`, `failed-review`, `failed-pre-push`.

## What it ran into (from the commit messages; mostly unverified)

- **The Docker sandbox didn't survive a 16 GB laptop.** Three minutes into `/dev`, a run took down the whole Docker VM. Capping the agent at 5 GB / 4 CPUs and docker-in-docker at 1.5 GB didn't save it. The same day the attempt dropped the sandbox for a host worktree (`121e09fb2`). lightsout made the same call in ADR 0008.
- **Background tasks lose the question.** A task notification restarts the session after its answer, and the JSON then holds only the last turn. A `QUESTIONS:` block written before that turn is lost. Fix: `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`, and the Monitor tool is denied.
- **`is_error` needs care in jq.** `.is_error // true` marks every run as failed, because jq's `//` also replaces `false`.
- **Windows git problems.** Git Bash sometimes fails to start git ("Bad address"), so calls are retried three times. `core.autocrlf=true` produced CRLF worktrees that failed Biome, so it's forced off for the run's own git calls.
- **e2e runs in WSL on Windows.** Each item gets a private copy, a Postgres container and a port pair, so runs don't collide. A keep-alive `wsl sleep` holds the VM up.
- **Factory skills come from the factory checkout, not the item's branch.** The item's branch may predate them. They're overlaid and hidden from git with `skip-worktree` and exclude lines.

## How it compares to lightsout's ADRs

| lightsout decision | Work factory | Note |
|---|---|---|
| ADR 0001: thin layer on Sandcastle (Docker) | No sandbox; host worktree | Docker ran out of memory on the work laptop. |
| ADR 0006: Gate outside the sandbox | Independent fresh-session reviewer, plus pre-push hooks run by the script | The reviewer is an LLM judge, which ADR 0006 rejected as the only check. Its rules are strict and evidence-based, though, and the red-before / no-weakening rule is close to loki-mode's sealed tests. |
| Ask channel `notify` with a timeout (ADR 0003) | `QUESTIONS:` ends the run; no resume, no timeout | Same question shape as Kumar's self-contained questions. |
| Task states (ADR 0005) | Run states in the ledger, not on the ticket | Finer-grained failure states; no `waiting`. |
| Assumption log | `item.yaml` `assumptions`; the reviewer checks them against the diff | A design for the enforced Assumption log the synthesis called unsolved; untried. |
| Factory separate from Targets | Lives inside the Target repo | It reuses that repo's skills (`/dev`, `/qa`, conventions) heavily. |

## What lightsout took

- No Docker; host worktrees (ADR 0008).
- Leads to check when building: disable background tasks in headless runs; read `is_error` with `tostring`; force `core.autocrlf=false` for worktrees on Windows; questions in the form "question, context, default I'd pick".
