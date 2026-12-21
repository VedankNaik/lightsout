# Cloudflare security-audit skill

> **Review before sharing externally.** This note is about security tooling and quotes vulnerability-handling guidance. Check it before you post it outside this repo.

Researched 2026-12-21 against commit [`ff8913c`][sha] (2026-12-17). Labels: **Observed** (read in the source), **Inferred** (with confidence), **Implication** (what it means for us).

**Verdict.**
1. Worth installing, but as a weekly or pre-release whole-repo audit, not a daily tool. A full audit of a small repo takes 20-40 min; a medium one takes 1-2.5 h and $17-51 at effort `medium`.
2. Its diff-review mode does the same job as `/security-review`. It adds a threat-model file, a baseline from the last audit, and a gate that fails closed with exit codes and SARIF. For daily PRs, keep `/security-review`.
3. The full audit asks for your approval before it starts agents or makes network calls, so it is not a fit for unattended `claude -p`. Its scripted diff-review gate (zero-dependency Node) is the part to copy into the factory.

## Brief

| Field | Value |
|---|---|
| Link | <https://github.com/cloudflare/security-audit-skill> |
| Author | Cloudflare (org `cloudflare`). The contact listed is security-ai-research@cloudflare.com ([README L35][r35]). It is the seed of Cloudflare's harness described in the blog post by Grant Bourzikas, 2026-06-18 ([blog][blog]) |
| Licence | MIT ([LICENSE][lic]; `gh repo view` reports `mit`) |
| Latest version + date | No releases and no tags (`gh api .../releases` and `.../tags` both empty). Versioning is by commit only. The skill was rebuilt around a scripted unit review on 2026-11-27 (commit 0af7d42) ([#222][i222]) |
| Last commit | 2026-12-17T12:50:39Z, `ff8913c` "Ship the sparse-checkout fixture inside the skill…" (#246) ([commit][sha]) |
| Stars | 89,371 (the `gh repo view` field `stargazerCount`, read 2026-12-21). [uncertain: an unusually high count for a six-month-old repo; recorded as the API reported it] |
| Install in Claude Code | **Upstream way:** `git clone` the repo, then `cp -rL skills/security-audit ~/.claude/skills/security-audit`. The README says to "Copy it, with links resolved, rather than linking to the clone", and `plan-units.cjs` warns when the skill is a symlink ([README L41-69][r41]). **Super-board way:** `npx skills@latest add cloudflare/security-audit-skill --skill security-audit -a claude-code -y`. Without `-g`, the `skills` CLI installs into the *current project* by default, and its default install method is a symlink to a canonical copy ([skills README][skills], [skills commands L66, L129][skillscmd]). Inferred (medium): `-g --copy` gives the global copy-install that upstream asks for. |

## 1. What it does

**Observed.** One skill (`security-audit`) picks one of five modes from the request ([README L88][r86], [SKILL.md L10-41][s10]):

- **Guidance mode.** A security question or a focused review. It writes no audit files.
- **Threat-model draft.** One `THREAT-MODEL.md`-format file, which the owners then correct.
- **Diff review** ([DIFF-REVIEW.md][dr]). One change, one read-only agent, one bounded pass. It produces a merge-request comment, SARIF or GitLab Code Quality output, and a pipeline exit status.
- **Full audit = unit review (the default audit).** `plan-units.cjs` splits the repo into units of about 12 files. One read-only reviewer reads each unit, in parallel. Then come the merge, a second check of every finding, a cross-unit pass, and the optional passes that `advise.cjs` recommends: dependency check (OSV), lifecycle, entry points, variants, history, chains. Outputs: `FINAL-REPORT.md`, `final.json`, `findings.json`, SARIF and `baseline.json` ([README L90-116][r86]).
- **Six-phase audit.** The super-board description matches this mode, but it is *not* the default ([README L226-241][r226]):
  1. Reconnaissance produces `architecture.md` and `coverage-ledger.json`.
  2. Coverage-led hunting uses isolated hunters plus coverage critics.
  3. Candidate validation gives each candidate to a fresh verifier who tries to disprove it.
  4. Structured output writes `findings.json`, validated against `report-schema.json`.
  5. Independent record verification uses fresh agents.
  6. Reporting writes `REPORT.md`, `FINDINGS-DETAIL.md` and `NEEDS-VALIDATION.md`.

  It takes 120-150 agents and 6-9 h. In Cloudflare's own words it "found fewer of the known defects". Without a sandbox for target code, every result stays `needs_validation` ([README L116, L241][r116]).

**Vulnerability classes (Observed).** Core and absent-control classes are in `ATTACK-CLASSES.md`. Companion files cover:

- AI/LLM (prompt injection, agent tools)
- web protocol and auth
- client-side (DOM XSS, prototype pollution, `postMessage`)
- supply chain and CI/release
- cloud/IaC
- RPC and messaging
- resource exhaustion
- tenant isolation and data lifecycle
- desktop/mobile/IPC
- memory safety

Sources: [README L253-262][r245]. A packet gets only the companion sections that fit its code ([README L207][r205]).

**TS/Node coverage (Observed).**
- The classes are language-agnostic, with Node signals such as `child_process.exec`, `spawn` with `shell: true`, `vm.runInContext` and dynamic `import()` ([ATTACK-CLASSES L208-210, L299][ac]).
- `FRAMEWORK-DEFAULTS.md` has an **Express** section that matches `*.ts/*.mts/*.cts` files: CSRF, `trust proxy`, `express-session` defaults, CORS reflection, body-parser limits. It also has sections for Vite-transformed code and Cloudflare Workers/Pages/Durable Objects ([FRAMEWORK-DEFAULTS L63-73][fd]).
- The dependency check reads `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock` and `bun.lock` ([scan-deps.cjs L11][sd]).
- No section found for Fastify, Hono, Next.js or a plain Node CLI (checked: the `FRAMEWORK-DEFAULTS.md` headings).

**Implication.** It covers our stack: TS backend and CLIs, pnpm lockfile, a small web UI, plus the AI-agent classes that matter for a factory that runs Claude.

## 2. Interactive or unattended

**Observed.**
- **Full and six-phase audits are interactive by design.**
  - The agent runs `advise.cjs`, shows the plan, agent count, time and cost, and then "wait[s] for approval" before it starts agents ([SKILL.md L70][s70]).
  - It asks again before it sends package names to OSV and before it fetches dependency sources ([README L172][r172]).
  - One approval covers only the agents it named; more need another approval ([DELEGATION L26][d26]).
  - `run-agents.cjs` without `--yes` only prints its plan and exits with status 4 ([DELEGATION L110][d110]).
- **Diff review is built for headless CI.** The GitHub Actions example pipes the packet into any `REVIEW_AGENT` command on stdin and reads the reply from stdout ([gha example L11-14, L113][gha]).
- For a Claude Code reviewer, the skill's launcher uses `claude -p --tools Read,Grep,Glob --permission-mode dontAsk`, with `Read(//<dir>/**)` path rules and Bash/Write/Edit/web/Task denied ([DELEGATION L100][d100]).
- Inside a session, diff review runs as one agent and starts no subagents, except a single read-only checker for the optional second check ([DIFF-REVIEW L54][dr54]).

**Inferred (medium).** In `claude -p`, a full-audit request would end the turn at the approval question, because nothing can answer it. You can approve it up front in the prompt, but that works against the skill's design.

**Implication.** For the factory, use the diff-review scripts (`build-packet.cjs` → headless reviewer → `gate.cjs`). Do not use the conversational full audit.

## 3. Fit for daily TS/Node work

**Observed.** Upstream's own schedule ([README L120-132][r120]):

- **Each PR:** diff review with the last audit's baseline. Cost: 1 agent.
- **Each push or night:** incremental audit (`--baseline --stale-only`). In their runs it read about 13% of units and used 16-20% of the tokens of a full audit.
- **Weekly, before a release, or after a large feature:** full audit.
- **High-stakes code:** two runs merged. A single run finds about half of what repeated runs find ([README L132][r120]).

Most high findings were real; "about half of the medium and low ones were noise or overstated" ([README L187][r187]). On Claude Code 2.1.318 with `claude-opus-5-5` at `medium`, one small 5-unit repo took 18 min ([README L71-77][r71]).

**Implication (our fit).**
- Run one full audit now on lightsout, the factory being the risky part. Then run one weekly or before a release, on demand.
- Keep `/security-review` for each change.
- Adopt diff-review-with-baseline only if the factory needs a scripted, fail-closed security gate on merges.

## 4. Overlap

| | security-audit: diff review | security-audit: full audit | Built-in `/security-review` | anthropics/claude-code-security-review (Action) | `/code-review` |
|---|---|---|---|---|---|
| Scope | One change | Whole repo or `--scope` | Diff of branch vs origin default branch ([docs][cmds]) | PR diff, changed files only ([anth README][ar]) | Current diff/PR/branch/path, correctness bugs ([docs][cmds]) |
| Rules | Threat-model file read from the *base* (a PR cannot switch off its own review) ([DR L60][dr60]); baseline suppresses known findings ([DR L76][dr76]) | Unit review + second check + cross-unit, etc. | >80% confidence; excludes DoS, rate limiting, secrets on disk; prototype pollution/open redirect only if "extremely high confidence" ([command L36-45, L163][ac2]) | Same prompt as the slash command; README says the command "provides the same security analysis capabilities as the GitHub Action" ([anth README L141][ar141]) | Not security-focused |
| Verification | Optional second read-only checker, only when blocking findings lack high confidence; fails closed ([DR L84-118][dr84]) | Second check of every finding (1 agent / 10 findings) | Parallel sub-tasks filter false positives; drops confidence < 8 ([command L187-189][ac3]) | Separate false-positive filter (`findings_filter.py`) ([anth README][ar]) | n/a |
| Output | Comment, SARIF/Code Quality, exit 0/1/2/3/4 (2 = "did not run", 4 = "incomplete") ([DR L50][dr50]) | `FINAL-REPORT.md`, JSON, SARIF, baseline | Chat | PR comments, JSON artifact | Chat / PR comments |
| Covers resource exhaustion | Yes (companion file) | Yes | No (excluded) | No (excluded) | n/a |

**Implication.** The two diff tools are redundant for daily use. What security-audit adds is the gate semantics, the threat model and the baseline, and that it does not exclude DoS classes. The full audit has no built-in equivalent: nothing in Claude Code reviews code that is already merged.

## 5. Requirements

**Observed.**
- **Runtime:** Node.js 18+ and git. The scripts have no other dependencies ([README L31, L69][r31]).
- **Agent:** a harness with subagents. In Claude Code, use `general-purpose` with an explicit model, not `Explore` ([DELEGATION L58][d58]). Diff review needs tool use only ([README L192][r191]).
- **Network:** only the model provider by default. OSV (`api.osv.dev`) and the npm registry are contacted only after approval ([README L172][r172], [scan-deps.cjs][sd]).
- **API keys:** none beyond the model credential. CI passes `MODEL_API_KEY` as the reviewer job's only secret ([gha L29, L111][gha]).
- **Isolation:** the README asks you to run the agent in a disposable container or VM, with the repo mounted read-only and the agent started *outside* the target repo ([README L11, L19][r19]). The six-phase audit additionally needs an OS-enforced sandbox ([README L195][r191]).
- **Time and cost:**
  - small repo: 20-40 min
  - medium repo: 1-2.5 h, $17-51 at `medium` ([README L27][r27])
  - measured runs: 47 units ≈ $17 / 1-1.7 h; 183 units ≈ $51 / 2.5 h ([README L132][r120])
- **Not found** (checked: README requirements section, GitHub code search for `semgrep`, `npm audit` and `codeql` in the repo): any external SAST tool. Inferred (high): it is model-only plus its own Node scripts.

**Implication.**
- On Windows, upstream recommends Docker in WSL2.
- The super-board install line (project scope) conflicts with "start the agent outside the target repo" and with our rule to keep factory files out of target repos.

## 6. Context cost

**Observed.**
- One skill.
- The always-loaded frontmatter (name + description) is about 490 characters ([SKILL.md L2-3][s2]).
- `SKILL.md` is 39,847 bytes (Inferred: about 10k tokens), loaded when the skill triggers.
- The folder has 85 files, 2.02 MB: 38 `.md` files (549 KB) plus `.cjs` scripts and tests, read on demand (`git/trees` API sizes, [tree][sha]). The largest reference is `UNIT-REVIEW.md` (63.5 KB).
- One user could not add it to a tool with a file-size cap, because `cross-unit.cjs` exceeds 100k characters ([#209][i209]).

**Implication.** It is cheap until triggered. The description fires on "security review of one change" too, so it may compete with `/security-review` on phrases like "security review this branch". Inferred (medium).

## 7. Evidence from users

**Observed.**
- **[#128][i128] (2026-11-01):** on Windows with no sandbox, an agent following the old "scratch-local HOME" instruction deleted the real `~/.claude`, `~/.ssh` and a Python install. The rebuild added "never reset host state" ([#222][i222]). A comment on #128 says a TS-monorepo audit with no sandbox spent about 43 agent runs that could only end `needs_validation`.
- **[#134][i134] (open):** findings cite file and line but no bytes, so a made-up finding passes the schema validator. Its proposed fix is a required byte-for-byte `quote`.
- **[#235][i235] (open):** six places where a run "look[s] complete while work is missing". Partly fixed in #236/#238 (see the [commits][sha]).
- **[#144][i144]:** NVIDIA SkillSpector flags the skill itself as CRITICAL/DO_NOT_INSTALL. Every hit is attack-class documentation or test fixtures; closed as not planned.
- **[#114][i114]:** 65 open PRs, 0 merged in 42 days (2026-10). A community hard fork followed ([#171][i171]).
- **False positives:** the vendor's own figure is about half of medium/low findings ([README L187][r187]). The blog reports the harness's validation rejection falling from 40% to 11% ([blog][blog]).
- No third-party benchmark found (checked: issues list, blog).

## Detailed: ideas worth borrowing for an unattended factory

1. **Exit codes that fail closed.** Exit 2 means "the review did not run", never "no findings". Exit 4 means the diff exceeded the packet budget and is treated as a failure ([DR L50, L143][dr50]). The factory's review step should make the same distinction.
2. **Threat model read from the merge base.** An agent's PR cannot weaken its own review ([DR L60][dr60]). This applies directly to a factory where agents write the PRs.
3. **The reviewer gets read-only tools and nothing else.** No shell, write or network, and only the model key. The comment is posted from a separate job that treats the reviewer output as data ([DR L152][dr152], [DELEGATION L100][d100]).
4. **A second checker with a fixed fact sheet.** Before it decides, the checker writes `input_controller`, `before`, `gain`, `blast_radius` and `preconditions`. Its verdicts are `confirmed`/`primitive`/`refuted`/`not-security`/`unclear`, and a refutation must cite file and line ([unit-review/verify.md][uv]). Use it only where it pays: upstream measured that it removes about a quarter of wrong blocks at `--fail-on medium` but costs about a quarter of correct blocks at `high` ([DR L118][dr84]).
5. **Baseline with stable ids.** Known findings never block a merge. An incremental audit rereads only changed units ([README L98-100][r86]).
6. **Report sections.** Findings, Primitives, Facts for the owners (questions only outside code can answer), and Refuted with reasons, "so that you can check the checker" ([README L180-187][r178]).
7. **From the blog:**
   - treat a zero-finding worker as suspect and requeue it
   - classify API errors that arrive as text inside a 200 stream
   - persist every stage keyed by run so work can resume
   - require a fail-to-pass test before a fix is committed ([blog][blog])
8. **From #134:** require an exact source quote in each finding and check it mechanically. Cheap insurance against invented findings.

## Sources

All accessed 2026-12-21.

[sha]: https://github.com/cloudflare/security-audit-skill/commit/ff8913ca900023b4b50b7d0db54fb9c321d7d29f
[lic]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/LICENSE
[r19]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L11-L19
[r27]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L25-L29
[r31]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L31
[r35]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L35
[r41]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L41-L69
[r71]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L71-L82
[r86]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L86-L100
[r116]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L116
[r120]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L120-L132
[r172]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L172
[r178]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L178-L187
[r187]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L187
[r191]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L189-L195
[r205]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L205-L212
[r226]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L226-L241
[r245]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/README.md#L245-L298
[s2]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/SKILL.md?plain=1#L1-L4
[s10]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/SKILL.md?plain=1#L10-L41
[s70]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/SKILL.md?plain=1#L70
[d26]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DELEGATION.md?plain=1#L26
[d58]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DELEGATION.md?plain=1#L58
[d100]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DELEGATION.md?plain=1#L100
[d110]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DELEGATION.md?plain=1#L110
[dr]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DIFF-REVIEW.md?plain=1#L1-L5
[dr50]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DIFF-REVIEW.md?plain=1#L50
[dr54]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DIFF-REVIEW.md?plain=1#L54
[dr60]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DIFF-REVIEW.md?plain=1#L60
[dr76]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DIFF-REVIEW.md?plain=1#L76
[dr84]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DIFF-REVIEW.md?plain=1#L84-L118
[dr152]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/DIFF-REVIEW.md?plain=1#L147-L157
[uv]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/unit-review/verify.md
[gha]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/diff-review/examples/github-actions.yml
[ac]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/ATTACK-CLASSES.md?plain=1#L205-L210
[fd]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/FRAMEWORK-DEFAULTS.md?plain=1#L63-L73
[sd]: https://github.com/cloudflare/security-audit-skill/blob/ff8913ca900023b4b50b7d0db54fb9c321d7d29f/skills/security-audit/deps/scan-deps.cjs#L1-L30
[blog]: https://blog.cloudflare.com/build-your-own-vulnerability-harness
[i114]: https://github.com/cloudflare/security-audit-skill/issues/114
[i128]: https://github.com/cloudflare/security-audit-skill/issues/128
[i134]: https://github.com/cloudflare/security-audit-skill/issues/134
[i144]: https://github.com/cloudflare/security-audit-skill/issues/144
[i171]: https://github.com/cloudflare/security-audit-skill/issues/171
[i209]: https://github.com/cloudflare/security-audit-skill/issues/209
[i222]: https://github.com/cloudflare/security-audit-skill/issues/222
[i235]: https://github.com/cloudflare/security-audit-skill/issues/235
[ar]: https://github.com/anthropics/claude-code-security-review/blob/0c6a49f1fa56a1d472575da86a94dbc1edb78eda/README.md
[ar141]: https://github.com/anthropics/claude-code-security-review/blob/0c6a49f1fa56a1d472575da86a94dbc1edb78eda/README.md?plain=1#L137-L147
[ac2]: https://github.com/anthropics/claude-code-security-review/blob/0c6a49f1fa56a1d472575da86a94dbc1edb78eda/.claude/commands/security-review.md?plain=1#L36-L45
[ac3]: https://github.com/anthropics/claude-code-security-review/blob/0c6a49f1fa56a1d472575da86a94dbc1edb78eda/.claude/commands/security-review.md?plain=1#L185-L189
[cmds]: https://code.claude.com/docs/en/commands
[skills]: https://github.com/vercel-labs/skills/blob/fbf1a44bbc4ba991ba6efdba08580f82dbbb8c75/README.md
[skillscmd]: https://github.com/vercel-labs/skills/blob/fbf1a44bbc4ba991ba6efdba08580f82dbbb8c75/docs/commands.md

- Repo and commit: [cloudflare/security-audit-skill @ ff8913c][sha]
- README: [L11-19][r19], [L25-29][r27], [L41-69][r41], [L71-82][r71], [L86-100][r86], [L120-132][r120], [L172][r172], [L178-187][r178], [L189-195][r191], [L226-241][r226], [L245-298][r245]
- SKILL.md: [L1-4][s2], [L10-41][s10], [L70][s70]
- DELEGATION.md: [L26][d26], [L58][d58], [L100][d100], [L110][d110]
- DIFF-REVIEW.md: [L50][dr50], [L54][dr54], [L60][dr60], [L76][dr76], [L84-118][dr84], [L147-157][dr152]
- [unit-review/verify.md][uv], [diff-review/examples/github-actions.yml][gha], [ATTACK-CLASSES.md][ac], [FRAMEWORK-DEFAULTS.md][fd], [deps/scan-deps.cjs][sd]
- Issues: [#114][i114], [#128][i128], [#134][i134], [#144][i144], [#171][i171], [#209][i209], [#222][i222], [#235][i235]
- Cloudflare blog, "Build your own vulnerability harness", Grant Bourzikas, 2026-06-18: [link][blog]
- anthropics/claude-code-security-review @ 0c6a49f: [README][ar], [README L137-147][ar141], [security-review.md L36-45][ac2], [L185-189][ac3]
- Claude Code docs, Commands: [link][cmds]
- vercel-labs/skills @ fbf1a44: [README][skills], [docs/commands.md][skillscmd]
