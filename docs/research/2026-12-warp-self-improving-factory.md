# "How to build a software factory that self-improves" (Warp)

Source: <https://www.warp.dev/blog/build-self-improving-software-factory>, dated 2026-12-09 (the day the Open Factory Spec was published), read 2026-12-14. The author is Ben Holmes; the page doesn't state his role. **It's a Warp product piece.** It sells Warp Factories, a Warp Learn course and a "Book a demo" call. Its dashboard figures ($17.93 per merged PR, an 81% pass rate over 852 runs) come from demo screenshots, so they're blog only. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md). This note adds to the [survey's Warp section](2026-12-factory-tools-survey.md#warp-factories) and the [spec note](2026-12-open-factory-spec.md). Links are pinned:

- D = `https://github.com/warpdotdev/docs/blob/f57d5961424ef06880ddcb2216c1cf64ab786277/src/content/docs/factories/` (the source of docs.warp.dev, 2026-12-12)
- C = `https://github.com/warpdotdev-demos/warp-learn-factory-checkpoints/blob/1d11c285f471af7efc48a950ec332b864fef0b75/unit-3-lesson-2-close-the-self-improvement-loop/` (the blog's course, 2026-12-08)
- S = `https://github.com/warpdotdev/open-factory-spec/blob/a2e08ab586c0c962b19a74cec89781c8bd6f88fa/`

## The loop, as Warp documents it

- **Signal: LLM scorer failures only.** Self-improvement is turned on per scorer, and "A failure is a score below the Scorer's pass threshold" (D`measure-and-improve/self-improvement.mdx`). The scorer field is `selfImprovement: true`, default `false` (D`factory-as-code.mdx#L1096`). PR outcomes (reverts, abandoned PRs) and human corrections are not direct inputs. The blog's Efficiency rubric reads "repeated user correction" from the transcript (C`scorers/efficiency/scorer.md`).
- **Trigger: a count or an age.** By default a scheduled check starts a run after an agent has "25 distinct unreviewed failures, or when its oldest unreviewed failure is seven days old" (D`measure-and-improve/self-improvement.mdx`). `selfImprovement.failedRunThreshold` sets the count from 1 to 50 (D`factory-as-code.mdx#L552-L561`). The course sets it to 3 (C`factory.yaml`). "Run now" can start a run with a single failure.
- **What changes:** application code, or the factory definition: "its prompts, skills, and configuration are version-controlled files, so a follow-up run can open a pull request against the factory definition" (D`measure-and-improve/self-improvement.mdx`). The blog's worked example adds `setupCommands` to a runner. The course's runner has exactly that change (C`runners/default.yaml`).
- **Who changes it:** a platform-managed agent. `self-improvement/agent.md` can set its model, secrets, MCP servers and extra guidance, and it gets its own `self-improvement/skills/` (D`factory-as-code.mdx#L1122-L1151`). Its default prompt isn't published: the course file is only a comment saying "We'll provide our set of instructions by default" (C`self-improvement/agent.md`).
- **Who approves it:** a person. "Nothing is adopted without your review". Warp "randomly requests one eligible reviewer" from a `reviewerType` pool (`admins` by default, `team`, `custom`, or `none`). Each PR has a "Regressions addressed" section that links the failing runs and scorer results (D`measure-and-improve/self-improvement.mdx`).
- **How a regression is caught:** the docs ask for a benchmark before adoption: "Benchmark factory-configuration proposals before applying them" (D`measure-and-improve.mdx`). A benchmark setup can name a "definition branch", which runs that branch's whole definition against production on the same tasks (D`benchmarks.mdx`). Benchmark success is still judged by a "built-in Correctness Scorer" (same page). Nothing runs that benchmark automatically, and no rollback is documented.
- **Metrics beside the loop:** cost per merged PR, PRs abandoned, revert rate, and "human touchpoints per merged PR" (D`measure-and-improve.mdx`). These are dashboard numbers. They don't trigger self-improvement.
- **"Insufficient evidence" counts as a pass.** In the Test Quality scorer, `insufficient_evidence` scores 0.5 and `passingScore` is 0.5, so a run the judge couldn't inspect never reaches failure analysis (C`scorers/test-quality/scorer.md`). This fails open, the opposite of the survey's idea 11.

## Where the blog disagrees with docs and spec

| Point | Blog | Primary source |
|---|---|---|
| When the self-improvement agent runs | "every few hours" (blog only) | A scheduled check whose interval isn't documented, or a count/age threshold (D`measure-and-improve/self-improvement.mdx`) |
| Minimum batch | "at least 10 failure cases per run", to avoid overfitting (blog only) | Default 25 or 7 days; the range is 1-50; the course uses 3 |
| Reviewer | CODEOWNERS routes the PR (blog only) | Warp requests one random reviewer from `reviewerType` |
| Regression check | Watch scorer pass rates after merging | Benchmark before applying (docs). The docs are stricter |
| `samplingRate` | 100 in the example; lower it to "10 or 25" | The docs default is 10 (D`factory-as-code.mdx#L1094`); the spec default is 100 (S`SPEC.md#L155`) |
| Spec support | Presented as part of the factory-as-code format | **Not in Open Factory Spec v0.1.** Scorers reject unknown keys except `x-` (S`schemas/scorer.schema.json#L11-L13`), so `selfImprovement: true` fails v0.1. There is no `selfImprovement` block in `factory.schema.json`. The course uses `schemaVersion: v1alpha2` (C`factory.yaml`), a third version beside v0.1 and the examples' `v1alpha1` |

## Against lightsout

| Mechanism | lightsout | Verdict |
|---|---|---|
| LLM scorers as the signal | Rejected: an LLM can't decide "done" ([ADR 0006](../adr/0006-gate-sealed-tests-then-private-check.md)), and an LLM judge for bench success ([ADR 0017](../adr/0017-bench-replays-merged-tasks.md)) | **Rejected.** Our deterministic equivalents already exist per Task: a sealed test failed, the private check returned repair or refused, a cap was hit, the number of repair rounds, and the Assumptions made |
| Collect failures, and act after N failures or an age | Nothing gathers failures across Tasks. `status` lists only open Tasks | **Gap, worth a ticket.** Make a digest of failed and held Tasks, grouped by Gate reason. File it as an issue on lightsout's own repo (it's already a Target, `targets/lightsout.json`) after N failures or D days. Use our signals, not a judge |
| The change is a PR to the factory, checked before adoption | lightsout changes land as Tasks through its own Gate and auto-merge ([ADR 0012](../adr/0012-auto-merge-after-sealed-tests.md)) | **Have it.** A digest issue would enter the normal pipeline. No separate self-improvement agent is needed |
| Benchmark a candidate branch before adopting it | `lightsout bench`, by hand, stamped with the lightsout commit (ADR 0017). Gating our own PRs on it was put off ("not now") | **Have it, manual, like Warp.** Warp's docs also leave it to a person. Revisit with ADR 0017's open question |
| Outcome metrics: cost per merged PR, revert rate, human touchpoints | `costUsd` per Task record. No roll-up, no revert tracking | **Gap, worth a ticket.** Revert rate is the outcome signal an auto-merging factory (ADR 0012) needs most. It's deterministic: a later merged revert of a lightsout PR |
| A human reviews every proposal | Auto-merge after sealed tests; held PRs get an agent review ([ADR 0016](../adr/0016-held-prs-get-an-agent-review.md)) | **Different by design.** Per the full-automation goal, a proposal is a Task like any other |
| Unscorable runs counted as passes | The Gate fails closed. Bench `error` is left out of the pass rate, but only for infrastructure stops (ADR 0017) | **Avoid** counting "couldn't tell" as a pass |

## Leads

- Warp's default self-improvement prompt is not published. How it groups failures and picks a fix is unknown.
- The earlier Warp post on scorers, cited by the spec: <https://www.warp.dev/blog/using-llm-as-a-judge-scoring-to-measure-your-software-factory>. Not read.
- The course pages behind the blog: [measure and improve](https://www.warp.dev/learn/build-a-self-improving-software-factory/measure-and-improve) and [benchmark models on real tasks](https://www.warp.dev/learn/build-a-self-improving-software-factory/benchmark-models-on-real-tasks). Not read.
- The `v1alpha2` schema used by the course: where it's published, and how it differs from `v1alpha1` and v0.1.
- Whether Warp counts a reverted factory PR as a scorer failure, or anywhere besides the dashboard. Not documented.
