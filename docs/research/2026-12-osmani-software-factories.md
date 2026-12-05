# "Software Factories, Light and Dark" (Addy Osmani)

Source: <https://addyosmani.com/blog/software-factories/>, dated 2026-07-20, read 2026-12-05. The author works on Claude Code at Anthropic. Nearly all of the post is opinion and framing. Its few cited facts are listed under "Data it cites".

## Summary

- A **software factory** is "many harnessed loops running at once, fed by a queue of work and drained through a review gate into production", with humans owning it from above. In the author's words, "It is not a bigger agent; it is an org chart made of loops."
- A **dark factory** ships code "that no human has read, verified only by other machines". A **lit factory** runs the same pipeline but moves human judgment *upstream*, to design and to a reviewed plan, instead of adding review at the end.
- **The main constraint is verification, not generation.** "Back pressure": hand a loop only as much autonomy as you can cheaply and reliably verify.
- **The failure mode is comprehension debt**: the gap between how much code exists and how much any human still understands. A dark factory takes it on "with the tests green the whole way".

## Its terms, mapped to ours

| Osmani | lightsout ([GLOSSARY](../../GLOSSARY.md)) | Note |
|---|---|---|
| Loop: gather context, act, check, repeat until a condition holds | Run (made of Iterations) | Same idea |
| Harness: the sandbox, tools, memory between runs, and the gates that define "done" | Sandcastle plus our Gate | His "harness" includes the gates |
| Queue of work | Intake | — |
| Automated checks: CI, static analysis, scanning, a review agent with a rubric | **Gate** | — |
| **Review gate**: the one human decision point ("judgment") | Human review of the draft PR | **Name clash.** Our Gate is automated, his review gate is human. Keep ours and never say "review gate" for it |
| Inner loop: the agent investigates, diagnoses, implements, tests, reports | The Run | — |
| Outer loop: a person decides whether this is the right fix, verifies, approves, and owns the consequences | Merging, plus the upstream grilling and spec | — |
| Plan reviewed before the loop runs | Readiness check, and grilling then `to-spec` then `to-tickets` | His "lit" move is ours already: judgment goes in up front |
| A step that can "go ask for more information" | Ask channel | Named only. **No pause mechanism is described**, which supports our survey's finding that pausing is the gap |

## What it adds to our research

1. **Back pressure as the rule for autonomy.** It gives a principled basis for risk tiers. Autonomy should follow how cheap and trustworthy verification is in that area. It is not a fixed setting. Low-stakes loops can run unattended; the example is one anti-pattern fixed per night, as one small PR. Auth, billing and public API contracts keep people in. This matches ADR 0003's risk split and the baseline report's risk-tiered merge.
2. **What makes a check worth automating:** it is cheap, it runs often, and it is **hard to fake**. Its examples are green/red oracles, type gates, property tests, and a review agent with a real rubric. "Hard to fake" is the case for running our Gate where the agent can't touch it.
3. **Short loops:** agents "hold up for three to ten steps, then start losing the thread past twenty". This is Dex Horthy's rule of thumb, via 12-factor-agents factor 10. It argues for ticket-sized Tasks (ADR 0002) and a fresh Run per Task. "Sprawling loops hide mistakes in the corners."
4. **Architecture is part of the Gate.** Types, test seams, short call stacks, clear boundaries and dependency injection make agent output checkable. A Target with poor seams can't earn much autonomy.
5. **Comprehension debt is a cost our design hadn't named.** Draft PRs that a person merges keep lightsout "lit". But reading the Assumption log and plan instead of the code is how comprehension debt builds up. This may be worth a glossary term if it starts to shape decisions.
6. **Our name is "dark factory" vocabulary.** "Lights-out manufacturing" is the dark extreme (FANUC since 2001). The design so far is a lit factory: humans own intake, readiness and merging. It's worth knowing that the name signals the opposite.

## What it doesn't cover

There's nothing on how to pause and resume, timeout policy, Assumption logs, sandbox details, spec or ticket formats, or cost figures beyond "generation and checks are near zero; review is the expensive part". It gives no tool comparison.

## Data it cites

- Bob Bemer coined "software factory" in "The economics of program production" (1968).
- FANUC has run lights-out factories since 2001 (Wikipedia). Xiaomi opened a dark factory in 2024 (no source given).
- Dex Horthy (HumanLayer) ran a fully automated code factory for about four months with no human reading the code. The author reports it second-hand from Horthy's AI Engineer World's Fair talk.
- The author claims, without a source, that teams drown in unread code three to six months in.

## Leads to follow

- Dex Horthy, "Harness Engineering is not Enough: Why Software Factories Fail" (talk): <https://youtu.be/htM02KMNZnk?t=27219>. A first-hand account of four months running dark.
- HumanLayer, 12-factor-agents: <https://github.com/humanlayer/12-factor-agents>. HumanLayer builds human-in-the-loop approval tooling, which bears directly on our ask and pause gap.
- The author's related posts: [loop engineering](https://addyosmani.com/blog/loop-engineering/), [factory model](https://addyosmani.com/blog/factory-model/), [comprehension debt](https://addyosmani.com/blog/comprehension-debt/), [own the outer loop](https://addyosmani.com/blog/own-the-outer-loop/).
