# lightsout

lightsout takes a **Task** (one ticket-sized piece of software work) and finishes it unattended in a **Target** repository, asking a human only when an open point genuinely needs one. Each **Run** ends in a **Delivery**, and the **Gate** (checks lightsout runs itself, outside the agent's reach) decides whether that Delivery may be marked ready. Terms are defined in [GLOSSARY.md](GLOSSARY.md).

## Set up a Target

1. Copy [`targets/example.json`](targets/example.json) to `targets/<name>.json`.
2. Set `path` to the Target's local checkout, and adjust `base`, `instructions`, `model` and `caps`.

The Target repo itself is never modified except by Deliveries. Config fields are described in the [v1 spec](docs/specs/2026-12-v1.md).

## Run

```
pnpm install
pnpm lightsout run <name> "<task text>"
```

Optionally put environment variables in a `.env` at the repo root. `pnpm typecheck` and `pnpm test` check lightsout itself.

## Design

- [v1 spec](docs/specs/2026-12-v1.md)
- [Architecture decisions](docs/adr/)
