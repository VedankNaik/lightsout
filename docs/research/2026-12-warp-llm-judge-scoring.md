# "Using LLM-as-a-judge scoring to measure your software factory" (Warp)

Source: <https://www.warp.dev/blog/using-llm-as-a-judge-scoring-to-measure-your-software-factory> (B), dated 2026-12-08, read 2026-12-14. The author is Zach Lloyd; the page doesn't state his role. **It's a Warp product piece.** It sells the scoring built into Warp Factories and ends with a demo call to action. Its numbers come from Warp's own factory and screenshots, so they're blog only. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md). The scorer and benchmark file format is already in the [spec note](2026-12-open-factory-spec.md) §2. The self-improvement loop that consumes scorer failures is in the [self-improving factory note](2026-12-warp-self-improving-factory.md). This note covers only the scorers themselves. Links are pinned:

- D = `https://github.com/warpdotdev/docs/blob/f57d5961424ef06880ddcb2216c1cf64ab786277/src/content/docs/factories/` (source of docs.warp.dev, 2026-12-12)
- CS = `https://github.com/warpdotdev/common-skills/blob/9b5c6382de5459fcb7aeb9a8de4aa9bb9a821e9d/.agents/skills/skill-doctor/scorers/` (the four rubrics the blog links, 2026-12-05)
- E = `https://github.com/warpdotdev/warp-factory-examples/blob/3d3bc5df1fe23192b90e1429a8bc4e91252711d4/examples/` (2026-12-11)
- S = `https://github.com/warpdotdev/open-factory-spec/blob/a2e08ab586c0c962b19a74cec89781c8bd6f88fa/`

## The pitch

- DORA metrics ("PR merge rate, cycle time, defect rate, time to fix errors") aren't enough. Agents leave "a complete digital record of their work", so you can grade past sessions directly. Scores become "another measurement of the efficacy of your factory", next to DORA (B).

## The mechanism, claim by claim

- **What a scorer is.** The blog says it "takes a prior agent trace as an input and returns a grade" (B). The docs correct this: "A Scorer assigns a classification, not a numeric grade" (D`measure-and-improve/scorers.mdx#L10`). Each label maps to a score in [0,1], and `passingScore` splits pass from fail (D`factory-as-code.mdx`, S`SPEC.md` §5.7).
- **One dimension per scorer.** Task compliance, efficiency, verbosity, code quality, plus custom checks such as "were our internal MCPs and Skills used" (B). Each rubric names what it leaves to another scorer. Code Quality says "Out of scope: how directly the agent worked (scored under Efficiency)" (CS`code-quality.md`).
- **What it reads.** The blog says it "loads an agent trace, brings all its inputs and outputs into context": prompts, tool calls, MCP results, images, PRs, specs, screenshots (B). The docs don't say. In practice:
  - Code Quality reads "the condensed transcript". If the diff isn't in it, the label is `insufficient_evidence` (CS`code-quality.md`).
  - Task compliance compares "the pull request against the work item" and says "Judge scope from the issue text, not from the pull request's description of itself" (E`sdlc-issue-to-pr/scorers/task-compliance/scorer.md`).
  - The redundant-tests rubric decides whether a test "would fail" on a defect by reading code, not by running it (B's [gist](https://gist.github.com/bholmesdev/dde836310fa881e47ca33e14762ce3be)).
  - **No rubric reads CI results or runs anything.** Every check is the judge reading text.
- **Output.** The judge records "a classification, score, and reasoning" (D`measure-and-improve/scorers.mdx#L23`). The rubrics ask for one to three sentences that name "what would have caught it: a lint rule, a repo convention the agent should have searched for, a test case, or a skill" (CS`code-quality.md`). So each failure comes with a proposed fix.
- **Sampling.** The blog says sampling "could be percent-based, it could be classifier based (e.g. 'score all my front-end tasks')" (B). The docs and the spec have only a percent `samplingRate`. **Classifier-based sampling is blog only.** The examples use 10 (E`warp-default-blueprint/scorers/Code%20Quality/scorer.md`), 25 (E`sdlc-issue-to-pr/scorers/task-compliance/scorer.md`) and 100 (gist).
- **Where scores go.** The factory's Metrics page has a Scorers tab: overall pass rate, runs evaluated, lowest Scorer, and a pass-rate trend for each Scorer (D`measure-and-improve.mdx`). Scoring a run again "replaces its previous result" (D`measure-and-improve/scorers.mdx#L25`).
- **How scores drive change.** You can read the failures and edit the skills by hand (B). Or set `selfImprovement: true` on the scorer and an agent opens PRs instead (see the [sibling note](2026-12-warp-self-improving-factory.md)). The example PR #638 cites prior run IDs, but its repo isn't named or linked: blog only.
- **Calibration against people.** The blog has none beyond "Once you get a feel for checking your scorers by hand" (B). The docs' first step is "score a few completed runs on demand. Compare its classifications and reasoning with your own review" (D`measure-and-improve.mdx#L74`). **No agreement rate, no labelled set and no check of one judge against another appears anywhere.**
- **Judges audit the prose gates.** Stage Transition Compliance grades whether the foreman declared its stage moves and whether any "transition bypassed an open gate". It samples 10% of runs (E`warp-default-blueprint/scorers/Stage%20Transition%20Compliance/scorer.md`). Warp checks its unenforced gates after the fact, on a sample.
- **Cost.** "For our internal factory, scoring currently accounts for about 3% of total token costs" (B). Blog only: no period, sampling rate or judge model is given. The docs file scoring under "background spend" (D`measure-and-improve.mdx#L31`).
- **Numbers.** The screenshots show an 80% pass rate (8 of 10 runs; Code Quality 6 of 10) with no method given. Blog only.
- **Benchmark success is a judge, too.** The built-in Correctness Scorer is "the judge that evaluates task results", and "A scoring error means a judge could not return a result; it is not a failing quality verdict" (D`benchmarks.mdx#L89`, `#L130`). This answers the spec note's open lead: the "built-in correctness scorer" is an LLM judge reading `successCriteria`. Benchmark tasks can be made from completed runs ("Add to benchmark", D`benchmarks.mdx#L93`).

## Where the blog, docs and rubrics disagree

- **Sampling:** classifier-based in the blog, percent-only in the docs and spec. The default is 10 in the docs (D`factory-as-code.mdx#L1094`) and 100 in the spec (already noted).
- **Does `insufficient_evidence` pass?** The rubric says such a session "is excluded from aggregation" (CS`code-quality.md`). Yet it scores 0.5, and the default blueprint sets `passingScore: 0.5`. Under the rule that a run passes when its score meets the threshold, "couldn't see the diff" counts as a pass (E`warp-default-blueprint/scorers/Code%20Quality/scorer.md`, same in Stage Transition Compliance and the gist). Whether the runtime excludes these runs is undocumented.
- **Field name:** the docs use `scope_mode` (D`factory-as-code.mdx#L1091`); the spec uses `scopeMode` (S`schemas/scorer.schema.json`).
- **Grade or label:** the blog says "grade"; the docs say "not a numeric grade" (above).

## Compared with lightsout

| Warp mechanism | lightsout | Verdict |
|---|---|---|
| A judge decides benchmark success (Correctness Scorer) | `bench` pass means the Gate, the sealed tests and the private check all passed | **Rejected** ([ADR 0017](../adr/0017-bench-replays-merged-tasks.md), citing [ADR 0006](../adr/0006-gate-sealed-tests-then-private-check.md)) |
| Benchmark tasks from completed runs | `bench --init` builds the suite from merged Tasks | **Have it**, and our success test can be run, not just read |
| A judge error isn't a failure | `error` outcomes are left out of the pass rate | **Have it** (ADR 0017) |
| A labelled LLM verdict with a reason, in a clean context | Held-PR review: `approve` or `concerns`, a JSON schema, and the Task text, diff and check output, never the builder's summary | **Have a narrow one** ([ADR 0016](../adr/0016-held-prs-get-an-agent-review.md)). It runs only on held PRs, it decides their merge, and nothing tracks it over time |
| Sampled quality scoring of every finished run, trended | Nothing. Auto-merged PRs ([ADR 0012](../adr/0012-auto-merge-after-sealed-tests.md)) get no quality signal after the Gate | **Gap**, not rejected by any ADR |
| Spend, cost per merged PR, revert rate, human touchpoints per merged PR (D`measure-and-improve.mdx#L31-L35`) | Each Task record holds cost, turns and repair rounds (`src/bench.ts`), but nothing totals them across production Tasks | **Gap.** These need no judge |
| Judges that audit prose gates after the fact | Not needed: our Gate is code | **Not applicable** |
| Calibration against people | None | Warp has none it can show either |

### Should lightsout score merged work with a judge? Both sides, not decided

ADRs 0006 and 0017 reject a judge deciding "done" or bench success. Neither covers measuring the quality of work that already passed the Gate.

**For:**
- The Gate checks the asked-for behaviour and the Target's own check. It can't see surplus tests, poor names or extra scope that still passes. Under ADR 0012, nobody reads most diffs.
- The judge would only advise, so a wrong verdict merges or blocks nothing. ADR 0006's "can't be enforced" doesn't apply.
- It would give `bench` a second axis: two configurations with the same pass rate could differ in diff quality.

**Against:**
- No one, Warp included, shows that the judge agrees with people. A rising trend could be the judge drifting, not the factory improving.
- A same-family judge risks the bias Anthropic reported: self-grading "reliably skew[s] positive" ([Anthropic, Mar 2026](https://www.anthropic.com/engineering/harness-design-long-running-apps), via the [survey](2026-12-factory-tools-survey.md)).
- A score drives nothing unless something reads it. Warp's reader is the self-improvement agent; lightsout has no such loop.
- Cheaper deterministic signals come first: revert rate, repair rounds, cost per merged Task and the rate of held-PR `concerns`. None of these needs a judge.

## Leads

- The `skill-doctor` skill in warpdotdev/common-skills holds the four rubrics. How it applies them (scoring a local transcript?) wasn't read.
- Warp's [benchmarks post](https://www.warp.dev/blog/warp-factory-benchmarks) and the [Warp Learn Unit 3](https://www.warp.dev/learn/build-a-self-improving-software-factory/measure-and-improve) weren't read.
- PR #638 ("triage: stop after completion report instead of polling the inbox"): repo not found.
- How the runtime treats `insufficient_evidence` when it totals pass rates.
- The trace API (<https://docs.warp.dev/reference/api-and-sdk/>): whether a judge could read the raw trace rather than the "condensed transcript".
