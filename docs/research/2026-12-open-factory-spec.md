# Open Factory Spec (warpdotdev/open-factory-spec)

Checked on 2026-12-13. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md). Repo metadata comes from `gh api repos/warpdotdev/open-factory-spec` on that day: MIT, created 2026-12-09, 1,157 stars, two commits, three open issues. Links are pinned:

- S = `https://github.com/warpdotdev/open-factory-spec/blob/a2e08ab586c0c962b19a74cec89781c8bd6f88fa/` (spec `main`, 2026-12-10)
- E = `https://github.com/warpdotdev/warp-factory-examples/blob/3d3bc5df1fe23192b90e1429a8bc4e91252711d4/` (examples `main`, 2026-12-11)

Warp Factories, the product this spec comes from, already has a section in the [survey](2026-12-factory-tools-survey.md#warp-factories). This note covers the spec itself: what the file format can and cannot say.

## 1. Summary

- It is a **file format, not a runtime**. A factory is a directory: `factory.yaml` (repos, defaults, optional blueprint), `workers/<name>/worker.md`, `automations/`, `runners/`, `webhooks/`, `skills/`, `scorers/` and `benchmarks/`. YAML and Markdown-with-frontmatter, checked by JSON Schema 2020-12 (S`README.md`, S`SPEC.md` §2–3). Warp Factories is the only runtime.
- **Everything that decides is prose judged by an agent.** Transitions (`when`), gate conditions and stage `outputs` are natural language. "The foreman guides tasks through the Blueprint using its own judgment, so it can still adapt if a request asks to skip a step" (S`README.md`). Scorers are LLM judges. There is **no field for a deterministic check** anywhere in v0.1.
- **The human gate has no timeout, no default and no risk level.** A gate is `when` + `prompt` + `outputs`; "the stage pauses until a human response satisfies `outputs`" (S`SPEC.md` §5.3).
- **The parts worth taking are the measurement ones:** benchmark tasks pinned to 40-char commit SHAs with a `successCriteria`, a configuration matrix per suite, and scorer labels with a `passingScore` (S`SPEC.md` §5.7–5.8).
- **v0.1 and Warp's own examples disagree.** Every example says `schemaVersion: v1alpha1` while the spec requires `"0.1"` (E`examples/warp-default-blueprint/factory.yaml#L1`, S`schemas/factory.schema.json`). An outside validation run found 0/21 `factory.yaml`, 2/50 `worker.md` and 0/8 `scorer.md` files pass (issue #2, below). The live Warp schema also has `hooks` (`onAsk: deny | fail_run`) and `factoryConfigChecks`, which v0.1 dropped.

## 2. What the format says

### Layout and identity

- Workers, automations, runners and webhooks take their identity from their path. Scorers and benchmark suites use a `name` field, with the folder as a stable slug (S`SPEC.md` §2).
- Core objects reject unknown keys except `x-` keys. Runtimes "SHOULD place platform-specific configuration under a namespaced extension key (for example, `x-warp`)" (S`SPEC.md` §1).

### Inheritance

- Two chains: `workerDefaults` → `worker.md` → `automation.md`, and `scorerDefaults` → `scorer.md`. Scorers do not inherit the worker `model` (S`SPEC.md` §4).
- Omitted inherits. `null` inherits on `model`, `runner`, `networkPolicy`, `harness.type`, but clears on `harness.reasoningLevel` and `harness.auth`. Lists and maps (`secrets`, `mcpServers`) **replace** rather than merge; `[]` clears. An automation's `requiredRepos` add to the worker's (S`SPEC.md` §4).
- `model` and `harness` are mutually exclusive. `model: <id>` means the runtime's default harness. `harness` names one: the schema's examples are `oz`, `claude-code`, `codex`, `gemini`, `pi` (S`schemas/common.schema.json`).
- An implementer who built a validator from the schemas reports three ambiguities in §4: a worker `harness` meeting an inherited `model`, `harness.model` missing from both the nullable and clearable lists, and whether root-level `secrets` and `networkPolicy` are inherited at all (issue #3, comment by mfspxz).

### Workers

- Exactly one worker has `workerRole: foreman`. The other roles are `triage`, `spec`, `implement`, `review`, `verify`, `custom` (S`schemas/common.schema.json`).
- Frontmatter: `description`, `workerRole`, `spawnableBy`, `model` or `harness`, `runner`, `secrets`, `mcpServers`, `requiredRepos`, `networkPolicy`. The body is the prompt (S`schemas/worker.schema.json`).
- `spawnableBy` is an allowlist of siblings that may spawn this worker; omitted means foreman only. It is forbidden when a blueprint exists, because "the blueprint graph determines all spawning relationships" (S`SPEC.md` §5.2).
- **No caps.** There is no turn, time, cost or retry field. The `idleTimeoutMinutes` the survey found in Warp's docs is not in v0.1.

### Blueprint

- A graph of stages in `factory.yaml`. A stage is a leaf with a `prompt` (inline or `{file: stages/x.md}`) or a nested scope with its own `start` and `stages` (S`SPEC.md` §5.3).
- A stage whose `worker` equals its scope's worker runs **inline in that session**. A different worker runs as a **child run**, given `inputs` and read for `outputs` (S`SPEC.md` §5.3).
- Edges are evaluated in order. `end` must be reachable from `start` in every scope. Disconnected stages are allowed, so automations and benchmarks can enter mid-graph (S`SPEC.md` §5.3).
- A gate: optional `when`, required `prompt` and `outputs`. "When omitted, the gate always opens once the stage's work completes." Edges may refer to gate answers by gate name (S`schemas/factory.schema.json` `blueprintGate`).

### Automations, runners, webhooks

- An automation has `triggers` (`provider`, `event`, `filter`), targets a worker or a blueprint stage, and its body is the run prompt. Provider and event names are "runtime-defined". Cron is UTC (S`SPEC.md` §5.4).
- A runner is OS, arch, Docker image or macOS version, `instanceShape`, `setupCommands` and `computerUse` (S`SPEC.md` §5.5).
- `networkPolicy: {}` denies all non-platform egress. Secrets are names only and "MUST never appear in Factory files" (S`SPEC.md` §5.1).
- A webhook authenticates by `token`, `url-token` or `signature`. `deliveryIdHeader` must not name `Authorization` or `Cookie` (S`SPEC.md` §5.6).

### Scorers and benchmarks

- A scorer targets `workers`, `stages` or `scopeMode: task`. It returns one of at least two labels, each with a score in [0,1], with at least one on each side of `passingScore`. The Markdown body is the rubric and must not be empty (S`SPEC.md` §5.7).
- `samplingRate` defaults to **100** in the spec (S`schemas/scorer.schema.json`). Warp's docs said 10% (survey). The product and the spec disagree.
- A benchmark suite targets one worker, stage or the whole task, and lists named `configurations` that override `model` or `harness` per worker. A task has `title`, `prompt`, `successCriteria`, `tags` and `startingRepoRefs` pinned to full SHAs. A suite may override the runner and model of a "built-in correctness scorer", which is otherwise unspecified (S`SPEC.md` §5.8, S`schemas/benchmark-suite.schema.json`).

## 3. Warp's default blueprint, as an example of the format in use

E`examples/warp-default-blueprint/factory.yaml` is the richest example (about 545 lines):

- Root: `start` routes to `research` (a bounded question) or `work`. `work` is a nested scope: triage, spec, implement, review.
- **One `scoping` gate repeats on every stage.** "Send every open ask as one batch, each with the findings that bear on it and your recommendation. Include every ask you can foresee, so the user answers once." The output rule: "An instruction to proceed with asks unanswered settles them: take your recommen[dation]".
- The spec stage has an `approval` gate: "approved, changes requested with the feedback, or declined". That is our Plan gate, with "declined" as a third answer.
- The implement stage sets `review_decision: review | skip`, "when in doubt, review. Default."
- **Review is self-review by the same worker**, and it says so: "You wrote this diff. That is the hazard of this stage." It tells the worker to re-read the diff from the PR, not from memory, and to treat the PR description as a stranger's claim. Verdicts are `accepted`, `revision_needed` (only unambiguous findings, sent back to implement) or `human_decision_needed` (ambiguous findings posted to the PR as-is). "The verdict is advisory."
- A `handoff` gate on the whole scope waits for each PR to be merged, closed, or to need more work, and loops back to `work` with what arrived "verbatim".

## 4. What it means for lightsout

| Our piece | Open Factory Spec | Verdict |
|---|---|---|
| Gate (sealed tests + private check, ADR 0006) | Nothing deterministic. Review is advisory self-review, scorers are sampled LLM judges, transitions are prose | **Gap confirmed.** Issue #2 proposes exactly our private check: a `check` gate that runs a command in the stage's runner, exit 0 opens, non-zero blocks, output kept. Unanswered by Warp as of 2026-12-13 |
| Ask channel / `notify` timeout by risk (ADR 0003) | A gate waits until answered. No timeout, no default, no risk | **Gap.** The default blueprint's "proceed with asks unanswered settles them: take your recommendation" is the nearest thing, and only on a human's say-so |
| Asking well | "One batch, each with the findings and your recommendation. Include every ask you can foresee" | **Confirms** Kumar and 12FA. A good line for our Intent check prompt |
| Plan gate (ADRs 0004, 0011) | `approval` gate: approved / changes requested / declined | **Confirms**, and adds "declined" as an explicit end |
| Task states (ADR 0005) | None in the format. Stage names are the nearest thing | **Not covered** |
| Assumption log | None | **Gap confirmed** |
| Held PRs get an agent review (ADR 0016) | `accepted` / `revision_needed` / `human_decision_needed`, split by unambiguous vs ambiguous findings | **Worth comparing.** The split decides who acts on a finding: the agent fixes unambiguous ones, a person gets only the ambiguous ones |
| Target config (ADR 0013) | `factory.yaml` + `worker.md` cascade, skills scoped per worker | **Different shape.** Their factory lives *in* a repo and lists many repos. Our factory never puts files in a Target. Adopting the format would mean a lightsout-side tree that names Targets, which v0.1 allows (`repositories` is just a list) |
| Caps that don't burn while waiting | No caps at all | **Not covered** |
| Data isolation, sandbox | `runners` + `networkPolicy` + names-only secrets | Out of scope for us (ADRs 0007, 0008) |
| Measuring the factory | Benchmarks pinned to SHAs, config matrix, scorer labels and `passingScore` | **Fills a gap we have not named.** We cannot yet say whether a prompt or model change made lightsout better |

## 5. Ideas worth borrowing, ranked

1. **Benchmark tasks pinned to a SHA, replayed across configurations.** Our merged Tasks already are this data: the issue text, the base commit, and the sealed tests as `successCriteria`, but executable. Replaying them on a new model or prompt gives a pass rate per configuration with no LLM judge. This is stronger than the spec's own version, whose success test is a judge.
2. **Unambiguous vs ambiguous findings.** Route each review finding by who can act on it: the agent fixes unambiguous ones, the human sees only the ambiguous ones. It fits ADR 0016 and our "ask only when a person is needed" rule.
3. **"Send every open ask as one batch, with your recommendation; include every ask you can foresee."** One line for the Intent check prompt.
4. **"You wrote this diff" self-review instructions.** Re-read the diff from the forge, not from memory; treat the PR description as a claim. Useful only as advisory review, never as the Gate.
5. **Validation goes stale when the config changes** (issue #4). Record which benchmark run validated the current model, prompts and skills, and mark it "not yet validated" when any of them change. Cheap once (1) exists.
6. **Names-only secrets and `x-` extension keys** are good format hygiene if we ever publish our Target config as a schema.

Not worth copying:

- **Prose transitions and gates judged by the foreman.** The README sells this as flexibility ("can still adapt if a request asks to skip a step"). For an unattended factory it means no step is enforced. ADR 0006 already rejected an LLM deciding "done".
- **The same worker reviewing its own diff.** Their own prompt calls it a hazard.
- **Adopting the format now.** It has one runtime, two commits, its own examples fail it, and it cannot express our Gate, Ask timeout or Task states. If issue #2 lands, look again.

## 6. Leads

- **Issue #2** (command `check` gate, plus `hooks` and `factoryConfigChecks` from Warp's live `v1alpha1` schema). Watch for Warp's answer. If it is accepted, the spec gains our private check. The commenter mfspxz says they built a std-only Rust validator and executor "with hash-chained receipts", and that a failing check is best treated as "a failed stage with no edge out". Not located; their repo would be worth reading.
- **Issue #3** (roles, capabilities, credentials with scope and lifetime, model accounts with limits, lanes with WIP caps). "Accounts with session and weekly limits, runs leased onto them" is the problem lightsout #101 (retry after a Claude usage limit) meets. Their `merge: deny # the queue merges, never a role` matches ADR 0012: lightsout merges, the agent never does.
- **Issue #4** and the Verification Lease Internet-Draft it cites (`draft-marinonimoretto-verification-lease`).
- **Warp's live `v1alpha1` schema**: what `hooks.onAsk: deny | fail_run` does. It may be the unattended-mode switch the survey could not find.
- **The "built-in correctness scorer"** for benchmarks: named in the schema, not defined anywhere in the spec.
- **Other examples** in E`examples/`: `blueprint-revision-loop`, `ui-verification`, `self-hosted-worker` and `poteto-factory` were not read.
