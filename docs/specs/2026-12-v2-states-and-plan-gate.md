# Spec: Task states, the ticket Ask channel and the plan gate

Status: agreed 2026-12-05, following v1. Built from ADRs 0003, 0004, 0005 and 0010.

## Goal

A Task can stop to ask a question or get its plan approved, and carry on when someone replies on the ticket or from the command line, without anyone restarting it. Its state is always visible on the ticket.

## Flow

```
intake → plan → waiting (plan) → build → verify → ship → done
                     ↑ reply that isn't approval: re-plan
build → waiting (question) → build        any state → stopped
```

- **intake**: the Task is loaded and the worktree made. Then `plan`, or `build` if the plan gate is off.
- **plan**: one agent Run in Claude Code's plan mode (`--permission-mode plan`), which reads the code but changes nothing. lightsout posts the plan and moves to `waiting`.
- **waiting**: a question or a plan is open. A reply that approves the plan ("approve", "approved", "lgtm", "yes", "go", any case, alone on the reply) moves on to `build`. Any other reply is new instructions: a plan is redone, and a question is answered.
- **build**: the agent session is resumed to implement the plan, or started fresh when there's no plan. A result with `question` posts it and moves to `waiting`.
- **verify**: the Gate with repair rounds, as in v1.
- **ship**: Delivery, as in v1. Then `done`.
- **stopped**: failed, capped or out of repair rounds, with the reason.

Only lightsout moves a Task between states.

## Commands

- `lightsout run <target> <ref> [--plan | --no-plan]` starts a Task. The plan gate is off unless the Target sets `planGate: true` or the Task is started with `--plan` (ADR 0011, which supersedes ADR 0004's default).
- `lightsout resume <target> <task id> [--reply "<text>"]` continues a waiting Task with a reply given here or found on the ticket.
- `lightsout watch <target> [--every <minutes>]` resumes every waiting Task that has a reply on its ticket, checking every 5 minutes by default.
- `lightsout status [<target>]` lists Tasks that aren't done, with state, age and what they're waiting for.

## Out of scope

- The `notify` channel and its timeout (ADR 0003): next.
- Picking up new tickets on its own: Tasks are still started with `run`.

## Tickets

1. Task record and states: persist under `~/.lightsout/tasks`, move through the states in `run`, keep one status comment on the ticket (edited on GitHub, appended on Azure), and add `lightsout status`. []
2. Ticket Ask channel: a `question` moves the Task to `waiting`, and `lightsout resume` continues it from a reply on the ticket or `--reply`. [1]
3. Plan gate: a plan Run, the plan posted, approve or re-plan, `--no-plan` and `planGate`. [2]
4. `lightsout watch`: resume waiting Tasks that have replies. [2]
