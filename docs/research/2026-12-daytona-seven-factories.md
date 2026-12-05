# "The 7 best software factories: features and tradeoffs" (Daytona)

Source: <https://www.daytona.io/dotfiles/the-7-best-software-factories-features-and-tradeoffs>, dated 2026-12-02, read 2026-12-05. The author is Mislav Ivanda, a Developer Experience Engineer at Daytona.

**It's a vendor piece.** Daytona sells agent sandboxes and is named as a sandbox option for three of the seven tools (Mastra, Devin Outposts, Cursor self-hosted machines). There's no sponsorship disclosure. Everything below is the article's claim, second-hand from vendor docs. Use it as a lead list and verify against each vendor's own docs before relying on it.

## Its framing

- **Definition:** "A system that takes a unit of work, usually an issue or a request, and moves it to a reviewed pull request using agents, with humans involved at defined points." Also: "A coding agent fixes a bug. A software factory fixes a backlog."
- **What qualifies:** it takes work from team trackers, runs agents in the cloud, and supports team workflow (shared visibility, approvals, ownership). Local CLIs are excluded, which is why Sandcastle, Sortie and Pogon aren't on the list.
- **Three approaches**, usually blended: goal-driven, staged and learning.
- **Five dimensions:** intake; workflow control and approvals; execution environment; memory and learning; openness.

## The seven, by what matters to our gaps

| Tool | Asking and approvals | Verification and merge | Sandbox | Open? | Notable tradeoff (per article) |
|---|---|---|---|---|---|
| **Mastra Factory** *(new to our survey)* | Staged board (investigation, planning, building, review). "starts nothing on its own"; "plans always wait for a person"; per-phase auto-start and auto-approve | Live app preview per change; who opens PRs not stated | Cloud sandbox per session that pauses when idle and resumes with files and dependencies; any Mastra sandbox provider; self-hostable | **Apache-2.0** | Not 1.0; "doesn't rank, sequence, or filter incoming work"; no parent/sub-issue model |
| **Devin** | "Needs you" queue for decisions, permission requests and PRs | Not stated beyond PRs | VM per session from a YAML-blueprint snapshot; Linux, Windows, macOS/iOS, Android; Outposts on your own hardware | Closed | No bring-your-own LLM key; personal Markdown memory not shared with the team |
| **Factory** | Autonomy levels with org caps; Spec and Mission modes; Missions run an approved plan | Missions validation (see the survey) | Snapshots; persistent Droid Computers that auto-pause; self-hosted OpenCompute | Closed | Missions need "Agent Readiness Level 4"; "long-running plans accumulate errors" |
| **Cursor Cloud Agents** | **None:** "The agent auto-runs all terminal commands" | Rollouts check changes after deploy, up to 3 days | Isolated cloud machine per agent; network open by default, or allowlist | Not stated | Prompt-injection exfiltration risk; Slack sees public channels only |
| **OpenAI Codex cloud** | Developer reviews before commit or PR | Automated GitHub review guided by AGENTS.md | One workspace per task; state recoverable for 7 days | CLI Apache-2.0; cloud closed | No multi-stage pipeline; OpenAI models only |
| **GitHub Copilot cloud agent** | Doesn't ask (see the survey) | **Hard rule:** its draft PRs "must be reviewed and merged by a human"; it can't approve or merge; CI waits for a write-access approval | Hosted sandbox, Actions runners or your own Linux machine; firewall on | Closed | GitHub-hosted repos only; 59-minute sessions; one PR per task |
| **OpenHands "Software Factory" recipe** | Confirmation policies add human approval | Triage, developer and reviewer agents, plus a **watchdog that "merges only a current branch with passing independent acceptance statuses"** | Docker by default; Kubernetes or remote | MIT | The open-source edition is single-user, with no auth or isolation; "no persistent state" between sessions |

## Vendor numbers it repeats (unverified)

- Mastra, on its own codebase: merged PRs per engineer per week went from 9.5 to 16.9 (+78%). Median triage time fell from 6.9 hours to 11 minutes, with the agent doing 91% of triage. Median time from kickoff to open PR is 76 minutes.
- Devin: an Android bot merged 1,134 PRs in 44 days. Over 2,000 PRs a week inside Cognition.
- Cursor: "more than 30% of the PRs we merge at Cursor are now created by agents."
- OpenAI: engineers "merge 70% more pull requests each week" (at Codex GA).

## Conflicts with our survey (to verify)

**Resolved 2026-12-05 from primary sources** (details in the survey): (1) The Grok Build rename is current, announced 2026-11-30, and `cursor.com/docs/cloud-agent` now redirects (308) to `docs.grok.com`, so this article is stale on that point. (2) Both OpenHands claims are true: the April deletion removed the older resolver, and the "Software Factory" recipe with its watchdog is separate and current. (3) Mastra Factory and Warp Factories now have survey sections.

1. **Cursor vs Grok Build.** Our survey says "Cursor is now Grok Build", citing the Cursor changelog. This article, dated 2026-12-02, still describes "Cursor Cloud Agents" at `cursor.com/docs/cloud-agent`. One of them is out of date.
2. **OpenHands.** Our survey says the OpenHands resolver was deleted in April. This article describes a current OpenHands "Software Factory" recipe with an auto-merge watchdog. Both could be true (a removed resolver, a new recipe), but it needs checking against OpenHands' docs.
3. **Mastra Factory** is missing from the survey. It's open source (Apache-2.0), self-hostable, staged, plan-gated, and its sandbox pauses when idle. That makes it the closest open-source peer to Sandcastle-plus-gaps, and worth a primary-source section.

## What it adds to our research

- **A second open-source factory to compare with Sandcastle:** Mastra Factory. It has staged phases with per-phase approval and plans that "always wait for a person". That's the plan gate Osmani and Neon also recommend, built as a product.
- **The plan gate is now the common pattern.** Mastra, Factory Missions and Neon all approve a plan before building. Our design has a Readiness check but no plan approval.
- **A counter-example on merging:** OpenHands' recipe merges automatically when independent acceptance statuses pass. That's the "dark" end, the one Osmani and Horthy warn about, and it runs against our "a person merges".
- **Sandboxes that pause when idle** (Mastra, Factory) are how products avoid paying compute while a Task waits on a person. Neon does the same for data, through scale-to-zero.

## Leads to follow

- Mastra Factory: <https://mastra.ai/factory> (primary docs and repo).
- OpenHands' "Software Factory" recipe: <https://openhands.dev> (find the recipe's docs and the watchdog's acceptance-status logic).
- Resolve the Cursor and Grok Build naming conflict from the vendor's own pages.
