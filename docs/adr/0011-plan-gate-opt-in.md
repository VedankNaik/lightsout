# The plan gate is opt-in; a Task waits only when it needs a person

This supersedes ADR 0004's "on by default". A Task runs from intake to Delivery without stopping. It waits only when the agent asks a question it can't settle itself (ADR 0003 policy). The plan gate is still there, but now runs only when a Target sets `planGate: true` or a Task is started with `--plan`.

Tickets reach lightsout already specced and split (ADR 0002), so approving each plan only confirmed decisions made upstream. In practice the user wanted the factory to "finish till end and only wait when need human input". The plan gate did catch two plan changes. Both were small, and a reviewer could have caught them in the PR, or the ticket could have stated them.

## Considered Options

- **Keep it on by default** (ADR 0004): rejected, because it makes every Task wait on a person even when nothing is open.
- **Turn it on automatically when the plan has high-risk open points**: deferred. The question channel already covers a high-risk point, because the agent asks instead of planning around it.
