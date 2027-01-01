# lightsout

lightsout takes a **Task** (one ticket-sized piece of software work) and finishes it unattended in a **Target** repository, asking a human only when an open point genuinely needs one. Each **Run** ends in a **Delivery**, and the **Gate** (checks lightsout runs itself, outside the agent's reach) decides whether that Delivery may be marked ready. Terms are defined in [GLOSSARY.md](GLOSSARY.md).

## Set up a Target

1. Run `pnpm lightsout init <name> <path>`. It writes `targets/<name>.json` for the checkout at `<path>`, with a Gate filled in where it can tell. Or copy [`targets/example.json`](targets/example.json) to `targets/<name>.json` and set `path` yourself.
2. Fill in `instructions`, add at least one `gate` command (a run refuses a Target with an empty one), and adjust `base`, `model` and `caps`. For auto-merge, set `sealed`.

The Target repo itself is never modified except by Deliveries. Config fields are described in the [v1 spec](docs/specs/2026-12-v1.md).

## Skills and plugins

lightsout ships no skills, and agent calls skip your own Claude config, so a build depends only on its Target ([ADR 0013](docs/adr/0013-targets-opt-in-to-plugins.md)). Skills reach a run in two ways:

- **From the repo:** anything committed in the Target repo's `.claude/` is loaded for everyone who builds it.
- **From you:** list Claude Code plugin folders (absolute paths) in the Target's `plugins`. Each is loaded into every agent call. Say in `instructions` when to use them.

```jsonc
"plugins": ["C:/Users/me/.claude/plugins/cache/<marketplace>/<plugin>/<version>"],
"instructions": "… Use the tdd skill."
```

A missing or relative path fails when the Target loads. Update the path after a plugin update changes its version folder.

## Environment variables

The agent and the setup and Gate commands get a short default list of variables (`PATH`, home, temp, locale, proxy, git identity, `ANTHROPIC_*`, `CLAUDE_CODE_*` and similar), not the whole shell. Name any others in the Target's `passEnv`:

```jsonc
"passEnv": ["NPM_TOKEN", "DATABASE_URL"]
```

This limits accidental exposure only: the agent still runs as you ([ADR 0008](docs/adr/0008-host-worktrees-no-docker.md)). GitHub tokens stay out unless named.

## Run

```
pnpm install
pnpm lightsout run <name> "<task text>"
```

Optionally put environment variables in a `.env` at the repo root. `pnpm typecheck` and `pnpm test` check lightsout itself.

## Auto-merge

With `"merge": true` on a Target, a Task that has sealed tests which passed gets its draft PR marked ready and merged by lightsout ([ADR 0012](docs/adr/0012-auto-merge-after-sealed-tests.md)). Any other Task stays a draft PR. After marking the PR ready, lightsout merges only when the PR's checks pass. Pending checks (or none reported yet) are looked at again each `watch` round, for up to 60 minutes after delivery, without holding up other Tasks; `watch --until-idle` does not exit while one waits. Failing checks, a timeout, or a host whose checks can't be read leave the Task `done` with the PR open and `mergeError` on its record. A PR with no checks at all merges only when the Target sets `"allowNoChecks": true`. A failed merge likewise leaves the Task `done` with the PR open and `mergeError`. Azure Repos Targets are not merged yet: their PR stays a draft even with `merge: true`.

A Target can also list `"hold": ["src/hold.ts", "src/gate/"]`: repo-relative paths whose change (add, edit or delete) holds the merge as `touches safety-critical files: <paths>`. An entry ending in `/` matches everything under that folder; there are no globs. The list is read from the Target file, never from the Task's worktree. A held PR stays a draft with `mergeHeld` set.

A PR held for those reasons (not a base-sync hold) is first reviewed by a separate agent with a clean context; `approve` merges it and comments the notes on the PR, `concerns`, an invalid result or a failed call keep it held. A PR that touches CI or agent instructions is never reviewed and always waits for a person ([ADR 0016](docs/adr/0016-held-prs-get-an-agent-review.md)).

A Target can name a `"privateCheck": "<command line>"`: a program kept outside the Target repo ([ADR 0006](docs/adr/0006-gate-sealed-tests-then-private-check.md)). It runs in the fresh checkout, after the Gate and sealed tests passed, with `LIGHTSOUT_BASE` (the commit the branch is compared against) and `LIGHTSOUT_SEALED_RUN` (the sealed command, or empty). Exit 0 accepts, 1 asks for one repair round, 2 refuses; anything else (a crash, a missing program, a timeout) refuses. A refused Task stops without a PR. The field is read from the Target file only, and a Target whose first word is a path inside its own `path` fails to load.

A Target can name an optional `"afterMerge": "<command line>"`: a shell command run once, in the Target's `path`, after lightsout merges a PR, with `LIGHTSOUT_MERGE_COMMIT` (the merge commit, empty if it can't be read) and `LIGHTSOUT_PR_URL` in its environment. It has 10 minutes. The result is recorded on the Task (`afterMerge`). If it fails (non-zero exit, a crash or a timeout), lightsout pings every channel of the Target and pauses pickup for it; `pnpm lightsout resume-pickup <name>` lifts the pause. lightsout reverts nothing. The field is read from the Target file only.

With sealed tests, lightsout also scores how strong they are after the fresh check passed. In its own fresh checkout of HEAD it plants small single-edit bugs (a flipped comparison, `&&`/`||`, `true`/`false`, an integer plus one) on lines the Task added or changed, and runs the sealed command against each. The PR body gets a `## Sealed test strength` section: how many the tests caught and which survived. It never changes whether the Task ships or merges. `sealed.mutants` is the most bugs to plant (default 10; 0 turns it off); the whole step has a 10 minute limit.

## Independent reviews

Targets can request separate agent sessions after the fresh checkout passes its checks. Each reviewer receives the task, base and commit. Review costs count against the task budget. The builder gets one repair attempt for a fixable finding, shared with the fresh check. An inconclusive verdict, invalid response, missing evidence or changed checkout stops delivery. The PR includes the approved notes. Existing merge holds and sealed test requirements still apply.

```json
{
  "privateCheck": "node D:/checks/render.mjs",
  "reviews": [
    { "name": "Code", "instructions": "Check the diff against the issue and repository standards." },
    { "name": "Layout", "instructions": "Check the supplied image for clipping and overlap.",
      "evidence": { "context": "measurements.json", "images": ["result.png"] } }
  ]
}
```

With reviews enabled, the private check receives `LIGHTSOUT_HEAD`, `LIGHTSOUT_ISSUE` (empty outside GitHub) and a new `LIGHTSOUT_EVIDENCE` directory per attempt. Write the named files there. A context file can be JSON, Markdown or plain text. Images are optional PNGs in the configured order. Lightsout sends the evidence to the configured Claude reviewer, keeps the files under the local run directory and publishes review notes on the PR. Image reviewers have tools disabled. Reviews that use only the checkout need no private check.

For GitHub intake, set `"github": {}` to check GitHub dependency links as well as blockers in the issue body at intake, delivery and auto-merge. An optional `"github": { "issues": [10, 11] }` limits those runs to the listed issues. Use `{issue}` in the target instructions for the current issue number. Existing targets without these settings retain their normal intake and verification.

## Pings

When a Task moves to a state a channel listens for (by default `waiting`, `done` or `stopped`), lightsout sends "`<target>: <task title> is <state>`" plus the PR or ticket link (no question text, no code) to every channel in the Target's `notify` list. Pings go out in the background; a failed one is recorded as `pingError` on the Task record and never stops it.

`notify` defaults to `[{ "kind": "toast" }]` on Windows and `[]` elsewhere. Each channel takes an optional `on`, the Task states it fires on (any of them; default `["waiting", "done", "stopped"]`). Secrets come only from environment variables (put them in `.env`), never from the Target config; the config names the variable.

```jsonc
"notify": [
  // a Windows notification on this machine
  { "kind": "toast", "on": ["waiting", "stopped"] },
  // ntfy: POSTs to <server>/<topic>, the link goes in the Click header
  { "kind": "ntfy", "server": "https://ntfy.sh", "topicEnv": "LIGHTSOUT_NTFY_TOPIC" },
  // Telegram bot: sendMessage with chat_id and text
  { "kind": "telegram", "tokenEnv": "LIGHTSOUT_TELEGRAM_TOKEN", "chatEnv": "LIGHTSOUT_TELEGRAM_CHAT" },
  // any webhook taking { "text": ... }, e.g. a Slack incoming webhook
  { "kind": "webhook", "urlEnv": "LIGHTSOUT_WEBHOOK_URL" }
]
```

| Env var (default name) | Channel | Holds |
| --- | --- | --- |
| `LIGHTSOUT_NTFY_TOPIC` | ntfy | the topic (treat it like a password on ntfy.sh) |
| `LIGHTSOUT_TELEGRAM_TOKEN` | telegram | the bot token |
| `LIGHTSOUT_TELEGRAM_CHAT` | telegram | the chat id |
| `LIGHTSOUT_WEBHOOK_URL` | webhook | the webhook URL |

A channel whose variable is not set fails its ping with a message naming the variable.

## Watch in the background (Windows)

`pnpm lightsout watch <name> --once` runs one watch round and exits. `--max <n>` (a positive whole number) starts at most `n` new Tasks by pickup over the life of the process, oldest first; resumed and retried Tasks don't count. Once the limit is reached `watch` keeps resuming and retrying, picks up nothing new, and exits (also when fewer than `n` matched) when none of the Tasks it started can move on by itself (done, stopped with no automatic retry to come, or waiting for a person), printing how each ended. With `--once` the single round starts at most `n`. To run a round every few minutes without a terminal, register a Windows scheduled task:

```
pnpm lightsout schedule <name> [--every <minutes>]   # default 5; task "lightsout-watch-<name>"
pnpm lightsout unschedule <name>
```

The task runs without a window. Calling `schedule` again replaces the task (use it to change `--every`, or to move a task registered before the Activity feed off the old `watch-<name>.log`).

## Follow what it is doing

Every command (`run`, `resume`, `retry`, `watch`, and the scheduled rounds) writes each Activity, one timestamped line, to `~/.lightsout/activity-<name>.log`: Task state changes, the Gate, delivery, merges, pings, every tool call the agent makes (`Edit src/foo.ts`, `Bash pnpm test`), and one line per watch round. At 5 MB the feed moves to `activity-<name>.1.log`.

```
pnpm lightsout follow [<name>]   # the status, the last 20 Activities, then each new one as it happens; Ctrl+C to stop
pnpm lightsout status [<name>]   # one line per open Task: state, time in it, age, last Activity
```

Without a name, `follow` shows every Target's feed, each line prefixed with the Target.

## Report and bench

```
pnpm lightsout report <name> [--days <n>]   # outcomes of the last n days (default 30); a revert is a `git revert` commit on the base
pnpm lightsout mark <name> <run id> wrong   # mark a stopped or held Task as wrongly rejected; `report` counts these and shows cost and time per stage
pnpm lightsout bench --init <name>          # write targets/<name>.bench.json from merged Tasks that had sealed tests
pnpm lightsout bench <name> [--runs <k>] [--model <id>] [--resume] [--baseline]   # run that suite k times (default 1); --baseline also gives each Task to one plain Claude Code call and compares
```

`bench` needs the suite file from `bench --init`; `--resume` continues an interrupted bench.

## Design

- [v1 spec](docs/specs/2026-12-v1.md)
- [Architecture decisions](docs/adr/)
