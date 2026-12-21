# Outline: skill packs on the super-board Explore page

Question: which of these should the user set up for daily TypeScript/Node development in Claude Code, and where do they overlap?
Decision it feeds: what to install (user level, or per lightsout Target via `plugins`, ADR 0013).
Already installed: mattpocock-skills 1.3.1, ponytail 5.3.3. Built in: `/security-review`, `/code-review`, `/simplify`.
Stack: TypeScript on Node 24, pnpm, vitest, Playwright; CLIs, a small web Studio (vismaya), the lightsout factory.

## Items

| Item | Researched by | File |
|---|---|---|
| Impeccable (pbakaus/impeccable) | agent | items/impeccable.md |
| pstack (poteto; Cursor plugin + pstack-claude port) | agent | items/pstack.md |
| Cloudflare security-audit-skill | agent | items/cloudflare-security-audit.md |
| Matt Pocock skills (mattpocock/skills) | inline, from the installed 1.3.1 plugin + GitHub | items/mattpocock-skills.md |
| super-board + its writing standard | inline, from ../2026-12-super-board.md | items/super-board.md |

## Frozen fields

Brief (every item):
- Link, author, licence
- Latest version and date; last commit date; stars
- How to install in Claude Code (official plugin, marketplace, `npx skills`, unofficial port)

Moderate (the decision turns on these):
1. What it does: the skills, grouped by job
2. Interactive or unattended: which skills ask questions or wait for a person (safe in a lightsout run?)
3. Fit for daily TS/Node work: backend, CLI, frontend
4. Overlap with mattpocock-skills, ponytail, built-in `/security-review`, `/code-review`, `/simplify`, and the other items
5. Requirements: Node, browser, other models or CLIs, API keys, network
6. Context cost: number of skills whose descriptions load into every session
7. Evidence from users: open issues, complaints, known breakage

Detailed (if found): ideas worth borrowing for lightsout.
