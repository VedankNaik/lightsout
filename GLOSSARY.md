# lightsout

A tool that takes a ticket-sized piece of software work and finishes it unattended, asking a human only when an open point genuinely needs one.

## Work

**Task**:
One ticket-sized piece of work handed to lightsout, which ends in exactly one Delivery.
_Avoid_: job, ticket (the ticket is where a Task can come from, not the Task itself), issue

**Run**:
One bounded attempt at a Task. A Task that pauses for an answer resumes in a new Run.
_Avoid_: session, attempt, execution

**Task state**:
Where a Task stands: intake, plan, build, verify, ship, waiting, done or stopped. Each has exactly one meaning, and the current one is visible on the ticket.
_Avoid_: status, phase, "in progress"

**Activity**:
One thing lightsout or its agent did while working a Task, such as a Task state change, a tool call, a push or a ping, recorded the moment it happens so a person can follow along.
_Avoid_: progress, status, log line

**Activity feed**:
The running stream of Activities for a Target, kept so a person can watch it live or scroll back.
_Avoid_: log, output, console

**Assumption**:
A decision lightsout made without asking a human, always recorded so a reviewer can check it.
_Avoid_: guess, default

## Asking

**Readiness check**:
(Planned, not built yet.) A judgement, made before any code is read, of whether a Task's text is clear enough to start.
_Avoid_: triage, grooming

**Intent check**:
(Planned, not built yet.) A judgement, made by a separate agent after exploring the code, of whether to ask about each open point or to assume.
_Avoid_: uncertainty check, self-check

**Plan gate**:
A person's approval of the agent's plan before any code is written. Any reply other than approval goes back as new instructions.
_Avoid_: design review, sign-off

**Ask channel**:
Where lightsout sends a question: `none` (assume and record), `notify` (ping the owner and wait; on timeout a low-risk question takes its recommended default as an Assumption and a high-risk one blocks the Task) or `ticket` (comment on the ticket, pause, resume on reply).
_Avoid_: BA channel, "you" channel

## Edges

**Target**:
A repository lightsout works on. It receives Deliveries but never holds any of lightsout's own files.
_Avoid_: project, client repo, host repo

**Intake**:
Where a Task comes from: the command line, a markdown file, a GitHub issue, or an Azure Boards work item. A Jira ticket is planned, not built.
_Avoid_: source, input, trigger

**Gate**:
The checks lightsout runs itself, outside the agent's reach, to decide whether a Delivery may be marked ready. The agent saying "tests pass" never counts.
_Avoid_: CI, checks, verification, review gate (in factory writing that means the human decision point)

**Sealed tests**:
Acceptance tests written from the Task, by an agent working in a checkout of the code as it was before the Task (so it sees the existing code, not the Task's changes), and locked before the build so the agent can't change them. Part of the Gate.
_Avoid_: wall, holdout tests, agent-written tests

**Delivery**:
How a finished Task leaves lightsout: a commit, a branch or a pull request.
_Avoid_: output, result, handoff
