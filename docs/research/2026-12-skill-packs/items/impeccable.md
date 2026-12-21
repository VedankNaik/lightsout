# Impeccable (pbakaus/impeccable)

Researched 2026-12-21. Every GitHub file link is pinned to commit `cd6468b` (main on 2026-12-21). Numbers in brackets point to the Sources list at the end.

**Verdict:**
1. This pack is only for frontend design. It does nothing for CLI or backend TypeScript, and it does not overlap with mattpocock-skills, ponytail or the built-in review commands, which all review code.
2. It is worth trying in the Studio repo only, installed per project. Do not install it at user level: its hooks would then start at every session start, after every edit and at every turn end, in every repo, the lightsout factory included.
3. Its main commands (init, document, shape, critique, live) ask questions or need a browser. In an unattended run, critique says it is "degraded" and skips its questions. The ideas worth borrowing are the deterministic detector and the scored critique snapshot that tracks a trend over runs.

## Brief

| Field | Value |
|---|---|
| Link | https://github.com/pbakaus/impeccable [S1] |
| Author | Paul Bakaus [S1][S2] |
| Licence | Apache-2.0 [S1][S3]. The README says it "started from Anthropic's frontend-design skill" [S1] |
| Latest version + date | Latest stable skill release: **4.13.16** (2026-12-14). Latest beta: **4.13.20** (2026-12-21) [S4]. The plugin manifest on main says 4.13.16 [S2]. Super-board maps **4.5.2** (released 2026-10-09 [S5]), which is about 20 skill releases old |
| Last commit | 2026-12-21, merge of PR #2262, SHA `cd6468b` [S6] |
| Stars | 129,181 (GitHub API, 2026-12-21) [S7] |
| Install in Claude Code | **Plugin from the author's own marketplace:** `/plugin marketplace add pbakaus/impeccable`, then install Impeccable from `/plugin` [S1 L143]. **Or the npx installer:** `npx impeccable install` from the project root. It detects your coding tools, asks whether to install for this project or globally, and offers to add the design hook [S1 L128-134]. A manual copy into `.claude/skills/` skips the hook and the subagents [S1 L162-189]. The plugin is not in Anthropic's official plugin marketplace (not found; checked: `anthropics/claude-plugins-official` marketplace.json and a code search, 2026-12-21) |

## 1. What it does

Observed: it ships as **one skill** (`impeccable`) with 24 sub-commands (`/impeccable <command> <target>`). The plugin also ships 5 subagents and 3 hooks [S2][S8][S9][S10].

| Job | Commands (from the SKILL.md command table [S8]) |
|---|---|
| Plan and set up | `init` (alias `teach`; writes PRODUCT.md), `document` (writes DESIGN.md from code), `extract` (pulls repeated values into tokens and components), `shape` (plans UX before code), `craft` (deprecated alias for a plain build request) |
| Review | `critique` (UX review scored on Nielsen's 10 heuristics, 0-4 each, so out of 40), `audit` (technical checks: accessibility, performance, theming, responsive, implementation integrity; each scored 0-4) [S11][S12] |
| Steer | `bolder`, `quieter`, `distill`, `colorize`, `typeset`, `layout`, `animate`, `delight`, `overdrive` |
| Finish | `polish`, `harden` (UI errors, i18n, overflow, edge cases), `clarify` (UX copy), `adapt` (screen sizes and devices), `optimize` (UI loading and rendering performance), `onboard` (first-run flows and empty states) |
| Iterate live | `live` (pick an element in the browser and cycle through variants), `generate` (variants of a named element, no manual picking) |
| Utilities (reference files or CLI verbs, not in the command table) | `hooks` (on/off/status/ignore for the design hook) [S10], `doctor` (fixes drift in context files and hooks) [S13], `pin`/`unpin` (writes a separate shortcut skill such as `/audit`) [S1 L52][S14]. The bare `/impeccable` shows a menu that depends on the project [S15] |
| Deterministic detector | `npx impeccable detect`: "63 deterministic rules", "No LLM, no API key". Outputs JSON, GitHub annotations, SARIF and GitLab reports. TSX and JSX get the pattern rules only; rules about the rendered page need a URL [S1 L31, L76-124] |

Observed: super-board's list matches the commands. The differences: `craft` is now a deprecated alias, `hooks`, `doctor` and `pin`/`unpin` are utilities outside the command table, and audit covers five areas, not the three ("a11y, speed, mobile") the map names [S8][S12].

## 2. Interactive or unattended

| Command | Waits for a person? | Evidence |
|---|---|---|
| `init` | Yes. "Ask with the AskUserQuestion tool and wait", up to 3 question rounds. When headless, it infers the answers and labels every inferred fact | [S16 L25-29] |
| `document` | Yes. Up to 2 question rounds, and asks before overwriting an existing DESIGN.md | [S17 L52, L78] |
| `shape`, new builds | Yes. "ask and stop", then a decision page of layout cards for the person to pick from | [S18 L11][S19] |
| `critique` | Ends with questions to the user. In a headless or delegated run it opens with `DEGRADED: single-context`, skips saving its snapshot and closes with `Questions skipped`. Needs a browser for pages it can open, when one is available | [S11 L5-36] |
| `live`, `generate` | Yes. They need a running dev server and a browser, and the user clicks elements | [S20][S1 L68-74] |
| bare `/impeccable` | Shows a menu and "Never auto-run a command" | [S15 L11] |
| `doctor` | Applies its automatic fixes without asking. Its doc says "`init` and `document` are interactive, never unattended" | [S13 L18-20] |
| `polish` | Mostly works alone, but asks when a binding design rule cannot be inferred, and before changing factual copy | [S21] |
| Hooks | Run with no person. They "never block writes" and run "outside model approval": even when you deny the model's own commands, the first edit can download the engine | [S10 L75][S1 L242] |
| Telemetry | Asks once, the first time a new design fetches visual directions from the catalog | [S1 L246] |

Inferred (high confidence): `audit`, `harden`, `clarify`, `adapt`, `optimize` and the steer commands can run in a lightsout run, because they edit or report without asking. Implication: `init`, `document`, `shape`, `live` and `generate` should not be used in unattended Tasks. A previous version injected text that told the agent to treat Claude Code's "user is away" (auto mode) prompt as a harness default, so its interviews still ran. It was removed on 2026-12-13 after a user reported it [S22].

## 3. Fit for daily TS/Node work

- **Backend and CLI: no fit.** Observed: the skill's description triggers only on "a frontend: websites, landing pages, dashboards, app UI, components, native iOS/Android screens" [S8 L3]. The hook scans plain `.ts`/`.js` files only in projects that have PRODUCT.md, DESIGN.md or `.impeccable/` [S10 L5]. This changed after issue #1237 [S23].
- **Studio (small web UI): possible fit.** Inferred (medium confidence): Studio is an "Operate" surface. For that mode the skill asks for "precision and restraint" over bold work [S8]. The useful commands would be `critique`, `audit`, `polish`, `harden` and `clarify`, plus the detector in CI. The README says it is "strongest on interfaces that already exist" [S1].
- **Who it is for:** people who ship user-facing UI and want to avoid generic AI-made looks. **Not for:** repos without a UI.

## 4. Overlap

| Installed tool | Overlap | Note |
|---|---|---|
| Built-in `/code-review`, mattpocock `code-review`, `ponytail-review` | None to low | These look for correctness and standards problems in code. `critique` and `audit` judge UX and accessibility of the rendered UI [S11][S12] |
| `/security-review` | None | `harden` covers UI error states, i18n and overflow, not security [S8] |
| `/simplify` | Low | `distill` removes visual and UX complexity, not code [S8] |
| mattpocock `prototype` | Partial | Both explore "what a UI should look like". `shape`, `live` and `generate` do this inside the real app |
| mattpocock `grilling` / `to-spec` | Partial | `init` and `shape` run their own interviews about product facts [S16][S18] |
| ponytail (minimal change) | Tension, not overlap | Impeccable says "Finish the job. No hedging, no shortcuts" and "full commitment" on some surfaces [S8]. Inferred (medium confidence): on UI tasks the two sets of instructions will pull in opposite directions. Impeccable's "Refinement preserves" rule softens this for edits to existing UI |
| mattpocock `tdd` / `diagnosing-bugs` | None | Not found: Impeccable has no test or debugging commands [S8] |

## 5. Requirements

- **Node:** "only needed for `npx`". The skill runs a self-contained Rust engine binary "that ships next to it or downloads once into `~/.impeccable/bin/`" [S1 L138]. The launcher fetches it from GitHub Releases (`releases/download/engine-v<version>/…`) and checks it against `engine-checksums.txt` [S24].
- **Browser:** needed for `live` and `generate`. `detect <url>` "uses your installed Chrome or Edge". Critique uses an MCP browser when present, else the engine's `shot` command [S1 L84][S8 L15].
- **Shell:** on Windows, Claude Code runs hooks through Git Bash. A `.cmd` launcher also ships [S9][S25].
- **Other models, CLIs, API keys:** none required. The detector uses "No LLM, no API key" [S1 L31]. A paid **Pro plan ($20/mo)** adds 20 more detector rules, "Worlds", "Journeys" and Loop. Team ($50/seat) is "paused" [S26][S20 L7].
- **Network:** a one-time engine download, a daily update check, and a catalog fetch for new designs. `IMPECCABLE_OFFLINE=1` turns all fetches off. Telemetry is opt-in [S1 L246].
- **Subagents:** critique runs two isolated subagents and calls a run without them degraded [S11 L5-13].

## 6. Context cost

- Observed: **1 skill description** (about 200 characters plus an argument hint) [S8 L1-7] and **5 subagent descriptions** (asset-producer, documenter, finish-reviewer, manual-edit-applier, motion-reviewer) [S27]. Each `pin` adds one more skill [S14].
- Hooks: they start at **SessionStart, after every Edit/Write, and at Stop** (Stop has a 30 s limit) [S9]. When clean, plain files print nothing, but clean UI files print "a short ack" unless `hook.quiet` is set [S10 L5].
- What the SessionStart hook adds to the context: [uncertain]. Not found (checked: hooks.json, hooks.md, README).
- Per run: issue #1691 reports that "a `critique` run costs about 200k tokens before any fix", and about 2M subagent tokens for a +4 point gain on one landing page [S28].

## 7. Evidence from users

- 30 open issues and 70 open PRs. 643 issues filed in total (GitHub search, 2026-12-21) [S29]. Most open issues ask for features, for example #2276 (the detector reads cascade layers in the wrong order) [S29].
- **Windows hook breakage:** in 4.9.0 every Claude Code hook exited with code 127 on Windows because of backslash paths (#1462, closed 2026-12-01) [S25]. On a loaded Windows machine the turn-end hook took 33-39 s, so "sessions looked stuck" (#1237, fixed by #1373 and #1374) [S23].
- **Cost:** critique is expensive (#1691, open) [S28].
- **Prompt injection into the agent:** reported by a user who audits plugins (#1836). The maintainer removed it [S22].
- **Antivirus:** ESET flagged the Windows binary as a trojan (#740, closed) [S30].
- **Release pace:** 24+ skill releases between 2026-11-18 and 2026-12-21, several of them beta [S4]. Inferred (high confidence): breakage like #1462 can come back with any release, so pin a version.

## Detailed: ideas worth borrowing for lightsout

1. **A scored, saved critique with a trend** (Observed [S11 L105, L154-173]). Each heuristic gets a 0-4 score, every finding gets an ID with severity P0-P3, and a metadata JSON is saved (`total_score`, `max_score`, `p0_count`…). The next run marks each old finding `fixed`, `partly fixed` or `still open` and prints a trend such as `24 → 28 → 32`. Implication: lightsout reviews could save findings the same way, so a later Task proves each one fixed instead of re-reviewing from scratch.
2. **Separate judgment from the detector** (Observed [S11 L5-13]). The design review must finish before detector output enters, so "deterministic findings never anchor design judgment". The two run as isolated subagents, and a run that cannot isolate them must print a `DEGRADED` banner. Implication: a reviewer in a lightsout run should state when it ran in one context.
3. **Edit hook in two tiers** (Observed [S10 L5]). Cheap checks after every edit, and the broader checks once in a deduplicated Stop pass. The hook never blocks writes. Implication: this is a pattern for lightsout's own checks. Keep the per-edit cost near zero; #1237 shows what happens otherwise [S23].
4. **Narrowest ignore first** (Observed [S10, "Triage findings"]). The agent may add a value-level ignore itself, with a written reason, but must ask before ignoring a whole file or rule. Implication: a rule for how lightsout agents waive lint or check findings.
5. **Detector in CI** with SARIF output and exit code 2 for findings [S1 L83-124]. Implication: this can run in Studio's CI without an LLM.
6. **A headless path is written down** (Observed [S11 L36][S16 L29]). Interactive commands say what to do when nobody can answer: infer, label what was inferred, and report it in the first reply.

## Sources

All accessed 2026-12-21.

- [S1] README: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/README.md (lines cited inline, e.g. #L143)
- [S2] Marketplace and plugin manifests: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/.claude-plugin/marketplace.json , https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/.claude-plugin/plugin.json
- [S3] LICENSE: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/LICENSE
- [S4] Releases list: https://github.com/pbakaus/impeccable/releases (skill-v4.13.16 2026-12-14 stable; skill-v4.13.20 2026-12-21 prerelease)
- [S5] skill-v4.5.2: https://github.com/pbakaus/impeccable/releases/tag/skill-v4.5.2
- [S6] Last commit: https://github.com/pbakaus/impeccable/commit/cd6468b3fa292d0c1625ebf275e0221d14858b77
- [S7] Repo metadata (stars, licence, pushed_at): https://api.github.com/repos/pbakaus/impeccable
- [S8] SKILL.md: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/SKILL.md
- [S9] hooks.json: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/hooks/hooks.json
- [S10] hooks reference: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/hooks.md
- [S11] critique: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/critique.md ; rubric: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/critique-rubric.md
- [S12] audit: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/audit.md
- [S13] doctor: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/doctor.md
- [S14] pin implementation: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/crates/context/src/pin.rs
- [S15] routing: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/routing.md
- [S16] init: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/init.md
- [S17] document: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/document.md
- [S18] shape: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/shape.md
- [S19] new-work: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/new-work.md
- [S20] live: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/live.md
- [S21] polish: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/reference/polish.md
- [S22] Issue #1836 (autonomy directive removed 2026-12-13): https://github.com/pbakaus/impeccable/issues/1836
- [S23] Issue #1237 (hook overhead, Windows 33-39 s): https://github.com/pbakaus/impeccable/issues/1237
- [S24] Launcher script: https://github.com/pbakaus/impeccable/blob/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/skills/impeccable/scripts/impeccable
- [S25] Issue #1462 (Windows hooks exit 127): https://github.com/pbakaus/impeccable/issues/1462
- [S26] Pricing page: https://impeccable.style/pricing
- [S27] Subagents: https://github.com/pbakaus/impeccable/tree/cd6468b3fa292d0c1625ebf275e0221d14858b77/plugin/agents
- [S28] Issue #1691 (critique cost): https://github.com/pbakaus/impeccable/issues/1691
- [S29] Open issues: https://github.com/pbakaus/impeccable/issues?q=is%3Aissue+is%3Aopen ; #2276: https://github.com/pbakaus/impeccable/issues/2276
- [S30] Issue #740 (ESET false positive): https://github.com/pbakaus/impeccable/issues/740
