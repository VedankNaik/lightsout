# Claude Code docs (code.claude.com)

Checked on 2026-12-07 against Claude Code 2.1.337 (`claude --version`). Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md). Prefix:

- D = `https://code.claude.com/docs/en/` (each page also served as Markdown at `<page>.md`, which is what I read)

How the pages were found and read: `https://code.claude.com/docs/llms.txt` lists 220 English pages, and the sitemap lists the same set minus `claude-tag`. All 220 fetched with HTTP 200, 1.57 million words in all; the changelog alone is 15,900 lines. That is too much to read word for word, so: the pages that decide how lightsout calls Claude Code were read in full or in every relevant section, and every other page was skimmed by title, description and headings, with keyword searches (`-p`, `unattended`, `Windows`, `resume`, `permission`, `subscription`) run over the whole set. The appendix marks each page. Flags were checked against local `claude --help`, which doesn't list `--max-turns`. The CLI reference says "`claude --help` does not list every flag" (D`cli-reference`).

What lightsout does today (from `src/agent.ts`, `src/run.ts`, `src/result.ts`, `src/git.ts`): `claude -p --output-format json --model M [--resume S] --max-turns N --max-budget-usd B` plus either `--dangerously-skip-permissions` or `--permission-mode plan`, and `--disallowedTools "Bash(git push:*)"`. The prompt goes in on stdin, with `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` and `GIT_CONFIG_*` env set. A wrapper kills the process tree with `taskkill /T /F` on timeout. The result is the outermost `{...}` in `result`, checked with zod. Cost is `rec.costUsd += total_cost_usd` after every run. The agent works in host git worktrees under `~/.lightsout/worktrees/`, with no sandbox.

## 1. Summary

- **One bug.** On a resumed session, `total_cost_usd` reports the whole session's spend, earlier runs included (D`headless`, D`agent-sdk/cost-tracking`). lightsout adds that figure after every run, so every repair round, reply and resumed plan counts the earlier spend again. The Task's `costUsd` in the ledger is inflated.
- **Our runs inherit the user's whole personal setup.** `claude -p` without `--bare` loads `~/.claude/CLAUDE.md`, user hooks, plugins, skills and MCP servers, the claude.ai connectors, and the per-repository auto memory. That memory is shared by every worktree of the Target *and* by the user's own interactive sessions on it (D`memory`, D`agent-sdk/claude-code-features`). Also, two lightsout agents in bypass mode deliver cross-session messages to each other with no approval (D`cross-session-messaging`).
- **The docs advise against our permission setup.** `--dangerously-skip-permissions` is for "isolated containers and VMs only". For unattended work on the host they recommend auto mode, a classifier that checks each action, plus `--permission-prompts none` (D`permission-modes`, D`sandbox-environments`, D`headless`). On Pro/Max/Ultra/Team plans the classifier costs nothing extra (D`auto-mode-classifier-billing`).
- **`--json-schema` exists for `-p`.** It validates the final output against a schema, re-prompts on a mismatch, and returns `structured_output`. It can replace the brace-scraping in `src/result.ts` (D`headless`, D`agent-sdk/structured-outputs`).
- **No native sandbox on Windows.** The Bash sandbox and the `srt` sandbox runtime run on macOS, Linux and WSL2 only (D`sandboxing`, D`setup`). That confirms ADR 0008's upgrade path through WSL2. In the meantime, `permissions.blockReadsOutsideWorkingDirectories` and `blockWritesOutsideWorkingDirectories` narrow the risk ADR 0008 accepted, though they are not a boundary (D`settings-reference`).
- **Do not adopt the Agent SDK now.** It spawns the same `claude` binary over stdio (D`agent-sdk/hosting`). Its docs steer third-party products to API keys (D`agent-sdk/overview`, D`legal-and-compliance`). And `--bare`, which skips OAuth, "will become the default for `-p` in a future release" (D`headless`), which would break a subscription login. That is a risk to watch.
- **The built-in `--worktree` doesn't fit.** It puts worktrees inside the Target under `.claude/worktrees/` (D`worktrees`), the same objection ADR 0009 made to Sandcastle.

## 2. Areas

### 2.1 Headless / print mode and flags

- `-p` exits 0 on success and non-zero on failure. A failure inside the run, such as missing auth, prints as the result on stdout (D`headless`).
- Without `--bare`, `-p` loads hooks, skills, subagents, MCP servers, auto memory and CLAUDE.md, the same as an interactive session. It also runs a project's `.claude/settings.json` hooks and `.mcp.json` servers "even in a folder you've never trusted" (D`headless`, D`permissions` "What runs before you trust a folder").
- `--bare` skips all of that, but "never reads OAuth credentials or the system keychain", so it needs `ANTHROPIC_API_KEY`. It is "recommended for scripted and SDK calls" and "will become the default for `-p` in a future release" (D`headless`).
- Since v2.1.302, a `-p` run with no mode set starts in Manual (`default`) mode, and calls that need approval are denied (D`permission-modes` "Tool calls denied in `claude -p`").
- `--permission-prompts none` (v2.1.259+) denies anything that would prompt, removes `AskUserQuestion`, and lists the denials in `permission_denials` (D`headless`, D`cli-reference`).
- Background work: after the final turn, `-p` waits up to 10 minutes (`CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS`) for background subagents, workflows and Monitor watches. With `json` output it prints only the last turn's result (D`headless`). That confirms the reason in `agent.ts` for `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`. That variable also stops timed-out commands from moving to the background. MCP tasks and the Monitor tool still run in the background (D`env-vars`).
- In a `-p` run, background Bash commands are stopped after 10 minutes by default; `BASH_DEFAULT_TIMEOUT_MS` raises that (D`tools-reference` "Time limit for background commands").
- SIGTERM exits with code 143. Claude Code kills the Bash process tree, runs `SessionEnd` hooks, and leaves the interrupted turn unfinished. `CLAUDE_CODE_RESUME_INTERRUPTED_TURN=1` continues that turn on resume (D`headless`).
- Other flags that matter here: `--session-id <uuid>`, `--fork-session`, `--setting-sources`, `--settings <file-or-json>`, `--strict-mcp-config`, `--append-system-prompt-file`, `--fallback-model`, `--restricted`, which removes command-running tools and refuses bypass, and `--no-session-persistence` (D`cli-reference`).
- Error results (`error_max_turns`, `error_max_budget_usd`, `error_during_execution`, `error_max_structured_output_retries`) carry no `result` field, but they do carry `session_id`, `total_cost_usd`, `errors[]` and `permission_denials` (D`agent-sdk/agent-loop` "Handle the result", D`agent-sdk/typescript` `SDKResultMessage`).

**For lightsout:** after `--max-turns` or `--max-budget-usd` stops a run, `agent.ts` reports "agent error: unknown" (it reads `result`, which isn't there) and drops `session_id`, so that run can't be resumed. Use `subtype` and `errors[]` instead, and keep the session.

### 2.2 Structured output

- `--json-schema '<schema>'`, together with `--output-format json`, returns validated JSON in `structured_output`. Claude Code adds a `StructuredOutput` tool, re-prompts on a mismatch, and ends with `error_max_structured_output_retries` if no attempt is valid. If the field is missing, treat the run as failed (D`headless`, D`agent-sdk/structured-outputs`).
- Schemas are JSON Schema draft-07. Zod needs `z.toJSONSchema(s, { target: "draft-7" })`. `format` is treated as an annotation only (D`agent-sdk/structured-outputs`).

**For lightsout:** this can replace the outer-brace parse in `src/result.ts` and the sealer's `{files}` parse. Keep zod as the second check. The string-or-object `question` union becomes an object only. Before relying on it, test it with `--permission-mode plan` and with `--resume`; the docs don't cover either case.

### 2.3 Permissions and settings files (incl. managed)

- Precedence, highest first: managed, then `--settings`, then `.claude/settings.local.json`, then `.claude/settings.json`, then user. Lists such as `permissions.allow` merge across levels instead of overriding (D`settings`).
- Deny rules apply in every mode, `bypassPermissions` included, and allow rules do nothing in bypass (D`permission-modes`).
- `Bash(x:*)` means the same as `Bash(x *)` (D`permissions`). But "`Bash(git push *)` ... doesn't stop `git -C . push origin main`" or `git -c ... push`. The docs call a deny rule "not a security boundary" and point to a PreToolUse hook or the sandbox instead (D`permissions` "What a Bash rule doesn't match").
- On Windows with Git Bash, any Bash deny rule, including a scoped one like ours, silently turns the PowerShell tool off (D`tools-reference` "Bash deny rules also turn off the PowerShell tool"). So today our agent has Bash only.
- Protected paths (`.git`, `.claude`, `.mcp.json`, `.husky`, `.npmrc` and others) are writable in `bypassPermissions`, go to the classifier in `auto`, and are denied in `dontAsk` (D`permission-modes` "Protected paths").
- `permissions.denyInsteadOfPrompting` is the persistent form of `--permission-prompts none`. It can be set in user, managed or `--settings` only (D`settings-reference`).
- Managed settings on Windows: `C:\Program Files\ClaudeCode\managed-settings.json` or the `HKLM`/`HKCU\SOFTWARE\Policies\ClaudeCode` registry key (D`managed-settings`). They would apply to every session the user runs, so they don't suit a personal factory.

**For lightsout:** pass the factory's settings per run with `--settings`. It ranks above the Target's project settings and puts no file in the Target.

### 2.4 Native sandboxing (and Windows)

- The Bash sandbox runs on "macOS, Linux, and WSL2. On native Windows, Claude Code runs commands unsandboxed" (D`sandboxing`). Native Windows: "Sandboxing: Not supported" (D`setup`).
- It wraps shell commands only. File tools, hooks and MCP servers run outside it (D`sandboxing` "What runs outside the sandbox").
- The `@anthropic-ai/sandbox-runtime` (`srt claude`) wraps the whole process. It is a beta research preview, Linux/WSL2/macOS only, and by default denies writes to `.git/hooks`, `.git/config`, `.mcp.json`, `.claude/commands` and `.claude/agents` (D`sandbox-environments`).
- "Always run `--dangerously-skip-permissions` sessions inside a container, a VM, or the sandbox runtime" (D`sandbox-environments`).

**For lightsout:** this confirms ADR 0008's upgrade path, a WSL2 process sandbox. `srt` is the Anthropic-supported route to it, alongside Sandcastle's `bwrap()`. Its default denies are the same files `gitCodeFingerprint` checks.

### 2.5 Hooks

- There are 30+ events. `PreToolUse` can allow, deny, ask or rewrite a call. `Stop` can block with a reason; consecutive blocks are capped at 8 (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`). `SessionStart`, `SessionEnd` and `WorktreeCreate` hooks exist too (D`hooks`).
- A blocking hook (exit 2) takes effect before allow rules. Deny rules still beat a hook's "allow" (D`permissions` "Extend permissions with hooks").
- On Windows, file paths reach hooks with backslashes. Shell hooks should match `Bash|PowerShell`, and `"shell": "powershell"` is available (D`hooks`, D`tools-reference`).
- In `-p`, hooks from the repository's settings run without the trust dialog. The docs advise `--settings '{"disableAllHooks": true}'` or `--setting-sources` for repos you didn't write (D`hooks` "Workspace trust").

**For lightsout:** a `PreToolUse` hook passed with `--settings`, running a script from the lightsout repo, can refuse the git forms our deny rule misses (`git -C`, `git -c`, `git config`, `git push` in any form, `gh pr merge`). It is still text matching, not a boundary.

### 2.6 Subagents

- They're defined in `.claude/agents/*.md`, `~/.claude/agents`, or with `--agents <json-or-file>`. Frontmatter sets tools, model, `permissionMode`, `maxTurns`, `isolation: worktree` and memory (D`sub-agents`, D`cli-reference`).
- `--max-budget-usd` covers subagent spend (D`cli-reference`).

**For lightsout:** nothing to change. The sealer and the builder should stay separate sessions, as ADR 0006 has it.

### 2.7 Skills and plugins

- `--plugin-dir <dir|zip>` loads a plugin (skills, agents, hooks, MCP) for one session (D`cli-reference`, D`headless`).
- `system/init` in `stream-json` output lists loaded plugins, `plugin_errors` and `mcp_server_errors`, so CI can fail on them (D`headless`).

**For lightsout:** the factory's own rules could ship as a plugin loaded with `--plugin-dir` from the lightsout repo, which keeps them out of the Target. Not needed while the contract fits in the prompt.

### 2.8 MCP

- `--mcp-config` plus `--strict-mcp-config` replaces every other MCP source. claude.ai connectors load whenever the session uses a claude.ai login (D`agent-sdk/claude-code-features`).
- `--permission-prompt-tool mcp__x__y` routes permission prompts to an MCP tool (D`cli-reference`).

**For lightsout:** pass `--strict-mcp-config` so the agent gets none of the user's MCP servers or connectors. Our user runs gitnexus, Gmail, Slack and others.

### 2.9 CLAUDE.md and memory

- CLAUDE.md loads from the cwd and every parent directory, plus `~/.claude/CLAUDE.md`. If there is no CLAUDE.md, `AGENTS.md` is read instead (D`memory`).
- Auto memory is on by default. It lives in `~/.claude/projects/<project>/memory/`, where `<project>` comes from the git repository, so "all worktrees and subdirectories within the same repo share one auto memory directory". The retention sweep leaves it alone (D`memory`).
- `--setting-sources` without `user` drops the user CLAUDE.md, rules, skills, agents and settings. Auto memory, `~/.claude.json` and connectors still load regardless (D`agent-sdk/claude-code-features` "What settingSources does not control").

**For lightsout:** each Task's agent can currently read and write the same memory as the user's interactive sessions on that Target, and the memory of earlier Tasks. Set `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`.

### 2.10 Worktrees

- `--worktree <name>` creates `<repo>/.claude/worktrees/<name>` on branch `worktree-<name>`. `-p` skips the trust check. `-p` runs leave their worktrees and locks behind (D`worktrees`).
- In a session started with `--worktree`, Claude Code refuses edits and commands aimed at the main checkout, including `git -C` and `GIT_DIR` redirects. This applies only to sessions started with `--worktree` or `EnterWorktree` (D`worktrees` "How Claude Code enforces isolation").
- A `WorktreeCreate` hook can create the worktree anywhere, by printing its path (D`hooks`).

**For lightsout:** keep our own worktrees (ADR 0009). The isolation checks would help, but getting them means `--worktree` plus a `WorktreeCreate` hook that returns our path, and resume rules that refuse some worktree layouts (D`worktrees` "Claude Code refuses to use a worktree"). That is only worth a spike.

### 2.11 Sessions, resume, checkpoints

- `--resume <id>` finds the ID in any project on the machine, or takes a `.jsonl` path (D`headless`, D`sessions`).
- A resume doesn't restore `--settings`, `--mcp-config`, `--allowedTools`/`--disallowedTools`, `--add-dir` or `--plugin-dir`; pass them again (D`sessions` "Flags to pass again"). lightsout already does this.
- `claude -p --resume` starts in the mode a new `-p` run would. It returns to plan mode only when a `--permission-prompt-tool` is passed and no mode flag is (D`sessions`). We pass the mode explicitly, which is right.
- The system prompt is recorded on a conversation's first request and reused on resume until compaction (D`cli-reference` "System prompt flags in resumed conversations").
- Transcripts are deleted after `cleanupPeriodDays`, 30 by default (D`settings-reference`).
- Checkpoints don't track changes made by Bash (D`checkpointing`). They don't matter for `-p`.

**For lightsout:** a Task that waits more than 30 days loses its session (ADR 0010 counts on resume surviving). Also assign `--session-id` before each new run: a timed-out run prints no JSON, so its session ID is lost today.

### 2.12 Cost limits and usage reporting

- `--max-budget-usd` checks the client-side estimate after each response, so spend can pass the cap ("leave headroom"). Spend restored from earlier runs of a resumed session doesn't count toward it (D`cli-reference`, D`agent-sdk/agent-loop`).
- `total_cost_usd` and `modelUsage` are "client-side estimates, not authoritative billing data". A resumed call's total "counts the session's earlier spend" (D`agent-sdk/cost-tracking`).

**For lightsout:** our cap is per run, not per Task, so a Task can spend up to `maxBudgetUsd` × (1 + repair rounds + replies). Fix the double count by storing the last total per `session_id` and adding only the difference.

### 2.13 OTel and monitoring

- `CLAUDE_CODE_ENABLE_TELEMETRY=1` with OTLP, Prometheus or console exporters gives metrics (cost, tokens, lines, commits, PRs) and events (tool results, API errors, tool decisions), plus beta traces (D`monitoring-usage`).

**For lightsout:** skip for now. The JSON result and the run directory already hold what the ledger needs, and a console exporter writing to stdout could corrupt our JSON. I didn't test that.

### 2.14 CI integrations

- The GitHub Action (`anthropics/claude-code-action`) and GitLab CI/CD run Claude in the Target's CI, set up through a workflow file in the repository (D`github-actions`, D`gitlab-ci-cd`).

**For lightsout:** rejected already by ADR 0010, because it puts factory files in the Target. Nothing new here.

### 2.15 Cloud, web, scheduled, remote

- **Cloud sessions** (`claude --cloud "task"`) run in an Anthropic VM. "A separate proxy holds your GitHub token outside the sandbox." They need a subscription and count against plan usage. The VM clones from GitHub, not your local checkout (D`claude-code-on-the-web`, D`sandbox-environments`).
- **Cloud scheduled tasks**, formerly routines, run on a schedule, an API POST or GitHub events, in research preview. They start in auto mode, and scheduled runs are capped at 100 an hour per account (D`routines`).
- **Desktop scheduled tasks** and `/loop` run on your machine (D`scheduled-tasks`).
- **Remote Control** steers a local interactive session from a phone. It can't be set up with a `setup-token` token (D`remote-control`, D`authentication`).
- **Channels** push MCP events into a running session; research preview (D`channels`).

**For lightsout:** cloud sessions are the only built-in way to run "credentials out of the agent's reach" (eve's pattern, in the synthesis). But they clone from GitHub, and our Gate runs locally afterwards. Defer them as a possible sandbox for a Target that needs one (ADR 0009). Polling with `lightsout watch` (ADR 0010) stays. A routine's GitHub trigger can't wake up a process on our machine.

### 2.16 Agent SDK (TypeScript and Python)

- `query()` "spawns a separate `claude` CLI process" over stdio: one session per subprocess (D`agent-sdk/hosting`).
- The SDK adds `canUseTool` callbacks, in-process hooks, typed messages, `abortController`, `outputFormat`, `settingSources`, `persistSession`, and `spawnClaudeCodeProcess`, which can run the CLI in a VM or container (D`agent-sdk/typescript`).
- It has no top-level session timeout; you bound a session with `maxTurns` (D`agent-sdk/hosting` "Known limitations").
- "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK. Use the API key authentication methods..." (D`agent-sdk/overview`).

**For lightsout:** not now. Every flag we use exists on the CLI, and the CLI path is the one the legal page says plainly is fine for your own subscription (section 5). Revisit if we need `canUseTool` for an in-process ask flow, or `spawnClaudeCodeProcess` to run the agent inside WSL2.

## 3. What we can pick (ranked)

1. **Stop double-counting cost on resumed runs.**
   - What: keep the last `total_cost_usd` per `session_id`, and add only the increase.
   - Why: a resumed run reports the session's whole spend (D`headless`, D`agent-sdk/cost-tracking`).
   - Touches: `src/run.ts` (build, plan and sealed repair rounds), `src/gate.ts` (repair rounds), `src/agent.ts` (pass `session_id` through).
   - Effort: S. It's a bug fix, nothing built ourselves goes away.
2. **Cut the agent off from the user's personal setup.**
   - What: add `--setting-sources project,local`, `--strict-mcp-config` and `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`. Stronger variant: give the factory its own `CLAUDE_CONFIG_DIR` (for example `~/.lightsout/claude`) and a `claude setup-token` token in `CLAUDE_CODE_OAUTH_TOKEN`. Then the factory's settings, transcripts, memory and OAuth refresh lock are all separate from the user's.
   - Why: today the user's CLAUDE.md (which here tells it to delegate to Haiku subagents), hooks, plugins, MCP servers and repository memory all reach the agent (D`agent-sdk/claude-code-features`, D`memory`, D`authentication`).
   - Touches: `src/agent.ts`. Record it as an amendment to ADR 0009.
   - Effort: S for the flags, M for the separate config dir.
   - Check before adopting: whether the user's settings hold something the agent needs, such as `CLAUDE_CODE_GIT_BASH_PATH`.
3. **Turn off cross-session messaging for agent runs.**
   - What: pass `--settings '{"crossSessionInbound":"refuse"}'` and add `SendMessage ListAgents` to `--disallowedTools`.
   - Why: two `-p` sessions in bypass mode deliver messages to each other with no approval, and `-p` sessions bind an inbox socket (D`cross-session-messaging`, D`permission-modes`). Parallel Tasks could steer each other.
   - Touches: `src/agent.ts`.
   - Effort: S.
4. **Use `--json-schema` for the result contract.**
   - What: build the schema from the zod `Result` with the draft-7 target. Read `structured_output`, and keep `parseResult` as validation plus fallback. Do the same for the sealer's `{files}`.
   - Why: Claude Code re-prompts on a mismatch inside the same run, instead of the Task stopping with "result is not valid JSON" (D`agent-sdk/structured-outputs`).
   - Touches: `src/agent.ts`, `src/result.ts`, `src/run.ts` (`CONTRACT`, `sealPrompt`).
   - Effort: S to M. It replaces the brace-scraping half of `result.ts`.
   - Check first: plan mode and `--resume`.
5. **Swap `--dangerously-skip-permissions` for `--permission-mode auto --permission-prompts none`, on trial.**
   - What: run `today` both ways and compare.
   - Why: the docs reserve bypass for containers and VMs. Auto mode sends `.git`/`.claude` writes, force pushes, `git remote set-url`, `git reset --hard` and secret exfiltration to a classifier. In `-p` a block denies that one action and the run continues. On a subscription the classifier is free (D`permission-modes`, D`auto-mode-classifier-billing`, D`best-practices`).
   - Watch: since 2.1.337, a `-p` run ends `is_error: true` when the classifier couldn't check an action (D`changelog`). Auto mode is still not a boundary.
   - Touches: `src/agent.ts`, ADR 0008. It narrows the risk ADR 0008 accepted, but doesn't remove it.
   - Effort: M, because it needs real runs to tune.
6. **Block file-tool reads and writes outside the worktree.**
   - What: pass `--settings '{"permissions":{"blockReadsOutsideWorkingDirectories":true,"blockWritesOutsideWorkingDirectories":true}}'`.
   - Why: in every mode, bypass included, Read, Grep, Glob, Edit and Write refuse paths outside the working directories, such as `~/.lightsout/.../sealed/`. Recognized file-reading Bash commands are refused too, and settings-file writes are refused everywhere (D`settings-reference`, D`permission-modes`).
   - Limits: it doesn't stop `node -e` or other shell commands. Commands the parser can't trace end up denied in `-p`, which may break legitimate commands.
   - Touches: `src/agent.ts`, ADR 0008's accepted risk.
   - Effort: S to add, M to check against real Targets, for example a pnpm store outside the worktree.
7. **Add a PreToolUse guard hook for git.**
   - What: a hook passed with `--settings`, running a script in the lightsout repo, matching `Bash|PowerShell`. It denies any `git push`, `git -C`/`--git-dir` pointing outside the worktree, `git config`, and `gh pr merge|create`.
   - Why: `Bash(git push:*)` misses `git -C . push` and `git -c ... push` (D`permissions`). The hook sits in front of the after-the-fact `gitCodeFingerprint` check.
   - Touches: `src/agent.ts` plus a new script.
   - Effort: M. It adds to `--disallowedTools` rather than replacing it.
8. **Pre-assign session IDs and read error results properly.**
   - What: pass `--session-id <uuid>` on each new run and store the ID before spawning. On error results, use `subtype` and `errors[]` and keep `session_id`.
   - Why: a timed-out or capped run can then still be resumed or inspected (D`cli-reference`, D`agent-sdk/agent-loop`).
   - Touches: `src/agent.ts`, `src/run.ts`.
   - Effort: S.
9. **Set unattended env vars.**
   - What: `CLAUDE_CODE_RETRY_WATCHDOG=1`, with `CLAUDE_CODE_RETRY_WATCHDOG_MAX_USAGE_LIMIT_WAIT_MS` set below the wall timer, so a plan usage limit fails fast instead of being killed by our timer. Also `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1` (no side request for a title), and record `claude --version` in each ledger line.
   - Optional: `DISABLE_AUTOUPDATER=1` per run, or `autoUpdatesChannel: "stable"` user-wide. Updates install in the background and apply at the next start, so the plan and build of one Task can run on different versions (D`setup`).
   - Optional: `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` turns off telemetry, error reporting and updates. It also turns off feature-flag fetching and some features with it, such as the default PowerShell tool and MCP tasks in `-p` (D`env-vars`, D`data-usage`).
   - Touches: `src/agent.ts`, `src/run.ts` (ledger).
   - Effort: S.
10. **Survive transcript cleanup.**
    - What: when `--resume` fails with "No conversation found", resume the Task in a new session with a handoff note, or raise `cleanupPeriodDays`. Raising it is a user-wide setting, or the factory's own if pick 2's config dir is used.
    - Why: transcripts are deleted after 30 days (D`settings-reference`).
    - Touches: `src/run.ts`, ADR 0010.
    - Effort: S.
11. **Later: the sandbox runtime under WSL2** (`srt claude`, or `spawnClaudeCodeProcess` through `wsl.exe`).
    - Why: the only documented boundary that covers file tools, hooks and MCP as well as shell commands (D`sandbox-environments`).
    - Touches: ADR 0008 and ADR 0009, which can drop Sandcastle as the planned route.
    - Effort: L.

Not worth picking:

- `--bare`: no subscription login.
- Built-in `--worktree`: puts worktrees in the Target.
- GitHub Action and routines as intake: they put files in the Target, or run in the cloud away from the Gate.
- OTel: not needed yet.
- A Stop hook to enforce the JSON contract: `--json-schema` already does it.
- `--append-system-prompt-file` for `CONTRACT`: on resume the recorded system prompt is reused, so changes don't take effect, and the contract already rides in the prompt.

## 4. Findings that challenge an ADR or our current flags

- **ADR 0008 (host, no sandbox) together with `--dangerously-skip-permissions`.** The docs require isolation for this flag: "Required: a container, VM, or the sandbox runtime" (D`permission-modes` "Common setups"; D`sandbox-environments`). ADR 0008 frames the accepted risk as the agent *reading* things. The docs add that bypass also allows writes to protected paths (`.git`, `.claude`, `.npmrc`, shell rc files). Our fingerprint covers only the git config and hooks. Picks 5 to 7 narrow this. Only pick 11 closes it.
- **ADR 0009 ("runs Claude Code itself with `claude -p`").** It doesn't say *which* configuration the agent runs with. Today that is the user's whole `~/.claude`, including memory shared with their interactive sessions (pick 2). Also, the docs expect `--bare` to become the default for `-p`, and bare mode drops OAuth (D`headless`). When that ships, lightsout needs whatever opt-out is provided, or an API key. Watch the changelog.
- **ADR 0010 ("resuming a saved session survives both").** True, but only for 30 days by default (pick 10).
- **`--disallowedTools "Bash(git push:*)"`.** The syntax is still valid: `:*` equals ` *` (D`permissions`). But it isn't a boundary (`git -C . push` gets through), and on Windows it silently turns off the PowerShell tool (D`tools-reference`). That is harmless today. If we ever set `CLAUDE_CODE_USE_POWERSHELL_TOOL=1`, a `PowerShell(git push *)` rule is needed too.
- **`--max-budget-usd` as a Task cap.** It is per run and ignores restored spend (D`cli-reference`), so a Task's real ceiling is a multiple of it. The ledger's `costUsd` is inflated by the double count (section 2.12).
- **Plan gate (ADR 0011).** Confirmed safe: plan mode "keeps its blocks wherever Claude Code runs without an interactive terminal, including non-interactive runs with `-p`" (D`permission-modes`).
- **`taskkill /T /F` on timeout.** It is a hard kill: no `SessionEnd`, and the in-progress turn is lost. That is acceptable, since the docs describe a resumed session as continuing with the next prompt (D`headless`). A kill during an OAuth refresh can leave the shared refresh lock behind. Later runs then fail with "another Claude Code process is refreshing it" (D`errors`). Pick 2's separate config dir avoids sharing that lock with the user.

## 5. Subscription vs API key

- **Allowed:** "an end user signing in to the unmodified Claude Code binary with their own Claude subscription" (D`legal-and-compliance`). That is what `claude -p` on the user's own login is. The advertised Pro/Max/Ultra limits "assume ordinary, individual usage of Claude Code and the Agent SDK" (same page).
- **The Agent SDK on a subscription is a grey area.** Its docs tell third-party products to use API keys (D`agent-sdk/overview`). A personal factory isn't a product offered to others, but the CLI route is the unambiguous one.
- `--bare` and `CLAUDE_CODE_SIMPLE` don't read OAuth, the keychain or `CLAUDE_CODE_OAUTH_TOKEN` (D`headless`, D`authentication`). They are unusable on a subscription.
- `claude setup-token` gives a one-year subscription token for `CLAUDE_CODE_OAUTH_TOKEN`. It can't start Remote Control and doesn't load claude.ai connectors, which is a plus for isolation. It needs Pro/Max/Ultra/Team/Enterprise (D`authentication`).
- `total_cost_usd` on a subscription is an API-price estimate, not a bill. `--max-budget-usd` still caps on it (D`agent-sdk/cost-tracking`).
- Plan limits: on the session or weekly limit, `-p` fails ("You've hit your session limit · resets ..."). `CLAUDE_CODE_RETRY_WATCHDOG` can wait for the reset instead (D`errors`).
- Auto mode's classifier is free on Pro/Max/Ultra/Team, because the checks run server-side (D`auto-mode-classifier-billing`).
- Cloud sessions and routines require a subscription and draw on the same plan usage (D`claude-code-on-the-web`, D`routines`).
- The login lives in `%USERPROFILE%\.claude\.credentials.json`, readable by anything running as the user (D`authentication`), so a bypass agent can read the user's subscription credential. `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` strips credential env vars from the agent's subprocesses. It leaves `GIT_CONFIG_*` alone, but would also strip secrets a Target's tests need (D`env-vars`).

## Appendix: Pages read

All 220 English pages in `https://code.claude.com/docs/llms.txt` fetched with HTTP 200 on 2026-12-07 as `<url>.md`. `claude-tag` is in llms.txt but not in the sitemap; nothing was blocked, and no mirrors were used. Marks:

- **full**: read end to end.
- **part**: the lightsout-relevant sections read in full, the rest by headings.
- **skim**: title, description and headings, plus keyword searches across all pages for `-p`, `unattended`, `Windows`, `resume`, `permission` and `subscription`.

Skimmed because they don't bear on an unattended Windows factory: IDE (VS Code, JetBrains), desktop and mobile apps, Chrome, computer use, themes, keybindings, statusline, voice, fullscreen, accessibility, terminal config, mods (`plugins/mods/*`), Claude apps gateway, self-hosted environments, Bedrock/Vertex/Foundry/AWS/GCP providers, HIPAA/ZDR, artifacts, Claude Tag, champion and communications kits, and Code Review, PR Steward and approvals (GitHub-side products).

The changelog was read as entries 2.1.290 to 2.1.337, filtered for `-p`, resume, output, permission, budget and Windows entries. Earlier entries were not read.

- skim D`accessibility`
- skim D`admin-setup`
- skim D`advisor`
- part D`agent-sdk/agent-loop`
- part D`agent-sdk/claude-code-features`
- skim D`agent-sdk/configuration`
- part D`agent-sdk/cost-tracking`
- skim D`agent-sdk/custom-tools`
- skim D`agent-sdk/examples`
- skim D`agent-sdk/file-checkpointing`
- skim D`agent-sdk/hooks`
- part D`agent-sdk/hosting`
- skim D`agent-sdk/mcp`
- skim D`agent-sdk/migration-guide`
- skim D`agent-sdk/modifying-system-prompts`
- skim D`agent-sdk/observability`
- full D`agent-sdk/overview`
- skim D`agent-sdk/permissions`
- skim D`agent-sdk/plugins`
- skim D`agent-sdk/python`
- skim D`agent-sdk/quickstart`
- skim D`agent-sdk/secure-deployment`
- skim D`agent-sdk/session-storage`
- skim D`agent-sdk/sessions`
- skim D`agent-sdk/skills`
- skim D`agent-sdk/streaming-output`
- skim D`agent-sdk/streaming-vs-single-mode`
- full D`agent-sdk/structured-outputs`
- skim D`agent-sdk/subagents`
- skim D`agent-sdk/todo-tracking`
- skim D`agent-sdk/tool-search`
- skim D`agent-sdk/troubleshooting`
- part D`agent-sdk/typescript`
- skim D`agent-sdk/typescript-v2-preview`
- skim D`agent-sdk/user-input`
- skim D`agent-teams`
- skim D`agent-view`
- part D`agents`
- skim D`amazon-bedrock`
- skim D`analytics`
- skim D`approvals`
- skim D`approvals-classifiers`
- skim D`approvals-github-rules`
- skim D`approvals-policy`
- skim D`approvals-pull-requests`
- skim D`approvals-setup`
- skim D`approvals-troubleshooting`
- skim D`artifacts`
- part D`authentication`
- full D`auto-mode-classifier-billing`
- skim D`auto-mode-config`
- part D`best-practices`
- skim D`champion-kit`
- part D`changelog`
- skim D`channels`
- skim D`channels-reference`
- skim D`checkpointing`
- skim D`chrome`
- skim D`claude-apps-gateway`
- skim D`claude-apps-gateway-config`
- skim D`claude-apps-gateway-deploy`
- skim D`claude-apps-gateway-on-aws`
- skim D`claude-apps-gateway-on-gcp`
- skim D`claude-apps-gateway-spend-limits`
- part D`claude-code-on-the-web`
- skim D`claude-directory`
- skim D`claude-models-on-google-cloud-anthropic-managed`
- skim D`claude-platform-on-aws`
- skim D`claude-projects`
- skim D`claude-security`
- skim D`claude-ship`
- skim D`claude-tag`
- full D`cli-reference`
- skim D`cloud-environments`
- skim D`code-mode`
- skim D`code-review`
- skim D`code-review-costs`
- skim D`code-review-customize`
- skim D`code-review-local`
- skim D`code-review-pull-requests`
- skim D`code-review-setup`
- skim D`code-review-troubleshooting`
- skim D`commands`
- skim D`common-workflows`
- skim D`communications-kit`
- skim D`computer-use`
- skim D`context-window`
- skim D`corporate-launcher`
- skim D`costs`
- part D`cross-session-messaging`
- part D`data-usage`
- skim D`debug-your-config`
- skim D`deep-links`
- skim D`desktop`
- skim D`desktop-ios-simulator`
- skim D`desktop-linux`
- skim D`desktop-quickstart`
- skim D`desktop-scheduled-tasks`
- skim D`desktop-wsl`
- skim D`devcontainer`
- part D`env-vars`
- part D`errors`
- skim D`fast-mode`
- skim D`feature-availability`
- skim D`features-overview`
- skim D`fullscreen`
- skim D`gateways`
- skim D`github-actions`
- skim D`github-actions-cloud-providers`
- skim D`github-enterprise-server`
- skim D`gitlab-ci-cd`
- skim D`glossary`
- skim D`goal`
- skim D`google-vertex-ai`
- full D`headless`
- skim D`hipaa-setup`
- part D`hooks`
- skim D`hooks-guide`
- skim D`how-claude-code-works`
- skim D`interactive-mode`
- skim D`jetbrains`
- skim D`keybindings`
- skim D`large-codebases`
- full D`legal-and-compliance`
- skim D`llm-gateway`
- skim D`llm-gateway-connect`
- skim D`llm-gateway-protocol`
- skim D`llm-gateway-rollout`
- skim D`managed-mcp`
- part D`managed-settings`
- skim D`mcp`
- skim D`mcp-quickstart`
- part D`memory`
- skim D`microsoft-foundry`
- skim D`mobile`
- skim D`model-config`
- part D`monitoring-usage`
- skim D`network-config`
- skim D`output-styles`
- skim D`overview`
- part D`permission-modes`
- part D`permissions`
- skim D`platforms`
- skim D`plugin-evals`
- skim D`plugins/anthropic-marketplaces`
- skim D`plugins/cli-hints`
- skim D`plugins/cli-reference`
- skim D`plugins/code-intelligence`
- skim D`plugins/components`
- skim D`plugins/create`
- skim D`plugins/create-marketplace`
- skim D`plugins/dependencies`
- skim D`plugins/host-marketplace`
- skim D`plugins/install`
- skim D`plugins/loading`
- skim D`plugins/manifest-reference`
- skim D`plugins/marketplace-reference`
- skim D`plugins/measure`
- skim D`plugins/mods/admin`
- skim D`plugins/mods/api`
- skim D`plugins/mods/create`
- skim D`plugins/mods/events`
- skim D`plugins/mods/gallery`
- skim D`plugins/mods/interface`
- skim D`plugins/mods/overview`
- skim D`plugins/mods/reference`
- skim D`plugins/mods/test`
- skim D`plugins/mods/troubleshoot`
- skim D`plugins/org`
- skim D`plugins/overview`
- skim D`plugins/publish`
- skim D`plugins/relevance`
- skim D`plugins/security`
- skim D`plugins/troubleshooting`
- skim D`pr-steward`
- skim D`pr-steward-pull-requests`
- skim D`pr-steward-security`
- skim D`pr-steward-setup`
- skim D`pr-steward-troubleshooting`
- skim D`prompt-caching`
- skim D`prompt-library`
- skim D`quickstart`
- skim D`remote-control`
- part D`routines`
- full D`sandbox-environments`
- part D`sandboxing`
- part D`scheduled-tasks`
- part D`security`
- skim D`security-guidance`
- skim D`self-hosted-environments`
- skim D`self-hosted-environments-configuration`
- skim D`self-hosted-environments-deploy`
- skim D`self-hosted-environments-identity`
- skim D`self-hosted-environments-quickstart`
- skim D`self-hosted-environments-reference`
- skim D`self-hosted-environments-testing`
- skim D`server-managed-settings`
- part D`sessions`
- part D`settings`
- skim D`settings-example`
- part D`settings-reference`
- part D`setup`
- skim D`share-sessions`
- skim D`ship-command`
- skim D`ship-command-troubleshooting`
- skim D`skills`
- skim D`statusline`
- skim D`sub-agents`
- skim D`terminal-config`
- skim D`third-party-integrations`
- part D`tools-reference`
- skim D`troubleshoot-install`
- skim D`troubleshooting`
- skim D`ultrareview`
- skim D`voice-dictation`
- skim D`vs-code`
- skim D`web-quickstart`
- skim D`workflows`
- part D`worktrees`
- skim D`zero-data-retention`
