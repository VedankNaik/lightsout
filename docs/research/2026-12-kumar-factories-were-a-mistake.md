# "AI software factories were a mistake" (Tejas Kumar)

Source: <https://tej.as/blog/ai-software-factories-were-a-mistake>, dated 2026-12-04, read 2026-12-05. The author is an AI Engineer at IBM. The post is a first-hand account: he ran his own factory for 8 weeks to build his startup Daiku. A `pm` agent ran a Linear board and handed tickets to coding agents. The thesis, the diagnosis and his rules are opinion. The board figures are his own data and were not verified independently.

## Summary

- **Thesis:** "The agents can write the code. What breaks is everything that has to come back through a person." The failure is "the wire back to the person", not code quality. He has gone back to using one agent as a tool, and says "We're not there yet."
- **Scale:** 1,149 tickets in 8 weeks. 70 sat "In Progress", most untouched for 10+ days. "On my board it means 'somebody started this once'."
- **His conclusion:** "A factory is a machine for producing work faster than I can validate it!!"

## What broke, mapped to our design

| What broke | lightsout concept | Already covered? |
|---|---|---|
| Questions arrived with no context ("should we go with option B?" when he couldn't recall the options) | Ask channel question format | **Partly.** We batch questions with a recommended default for each. He adds that a question must stand on its own: what was being done, the options, the recommendation, and what stays blocked |
| The factory waited on decisions it could have made itself | Intent check, ask policy, ADR 0003 | **Yes, independently confirmed.** He uses Bezos's one-way and two-way doors: decide reversible things, report them in one line, and stop only for money, people's data or anything irreversible. That is our "ask only for behaviour, data, security or public API; otherwise assume and record" |
| Status was unclear ("accepted", "in review", "built but held", "pushed but not verified") | Task states | **Not yet.** We haven't defined Task states. The lesson is a few states, each with one meaning |
| Too much work in progress; Little's law makes items wait | Concurrency cap | **Partly.** The research has a concurrency cap; he caps WIP at **3** |
| He didn't trust output he hadn't seen run | Gate, Delivery | **Partly.** Our Gate catches broken work, but "done" for him is "I used it" |
| He lost the build-test-ship loop he enjoys, and lost track of what agents were doing | Comprehension debt (see the [Osmani note](2026-12-osmani-software-factories.md)) | **Not yet.** It's the same cost under another name |

## His rules

1. Build one thing at a time, and test it yourself before starting the next.
2. Cap work in progress at 3.
3. Decide reversible things and report them in one line. Stop only for irreversible ones.
4. Every question must stand on its own: what was being done, the options, the recommendation, and what stays blocked. His "Owner decision" label resolved 19 of 21 decisions this way.
5. "A ticket an agent closed is a claim. A feature I tried and said 'ship it' to is done." He labels this rule as opinion.

## What it adds to our research

- **The strongest evidence yet that the gap is the return path to a person, not code generation.** Osmani argues it, and Horthy ("review is the bottleneck", quoted second-hand here) and this post show it. It supports making the Ask channel and the Delivery handoff the core of any design, as ADR 0001 says.
- **A definition of done that counts a person.** Our Gate decides whether a Delivery may be marked ready. Neither the Gate nor a merge means "a person used it". For a solo builder, a WIP cap and "one thing at a time" may matter more than parallelism.
- **A checklist for asking well.** Each question should carry context, options, a recommendation, and what it blocks. Our earlier design (a batched comment with defaults and a hidden marker) lacks the context and blocked parts.
- **Task states need design.** Unclear status was one of his main pains. Any factory needs a small set of Task states, each with one meaning, visible on the ticket.

## Data it cites

- His Linear board: 70 tickets "In Progress", last touched as follows: 43 in 9–15 Nov, 21 in 16–22 Nov, 1 in 23–29 Nov, 5 in 30 Nov–4 Dec. 1,149 tickets in 8 weeks. "Owner decision": 21 opened, 19 done.
- Stack Overflow 2025 survey: 46% distrust AI accuracy, 33% trust it. 2026 survey: 48% trust AI when they can easily validate answers; 16% extend that to most tasks ([2025](https://survey.stackoverflow.co/2025/ai), [2026](https://survey.stackoverflow.co/2026/ai)).
- 16 of 33 main-stage talks at the AI Engineer Code Summit 2026 used "factory" ([FalkorDB recap](https://www.falkordb.com/blog/ai-engineer-code-summit-2026-recap/), as cited).

## Leads to follow

- Dex Horthy, "Why Software Factories Fail", written version: <https://github.com/humanlayer/advanced-context-engineering-for-coding-agents/blob/main/wsff.md> (being covered in the HumanLayer note).
- Steve Yegge's Gas Town: <https://github.com/steveyegge/gastown>. Mocked here, but it's a factory implementation the survey doesn't cover.
- Peter Piekarczyk, "Personal software factories are a waste of time": <https://www.peterp.me/articles/personal-software-factories-are-a-waste-of-time/>.
- The author's earlier "Source, Sink, Drain: How to Build an AI Software Factory": <https://tej.as/blog/source-sink-drain-ai-software-factory>. That's his design before it failed, and worth comparing with this post.
