# Targets opt in to Claude Code plugins; lightsout assumes none

lightsout is a framework, so it ships no skills and builds for no one's favourite workflow. Agent calls still skip the user's own Claude config (setting sources `project,local`), because a build should depend only on what its Target declares. A Target may now list Claude Code plugin folders in `plugins`, and each becomes a `--plugin-dir` on every agent call for that Target. The Target's `instructions` say when to use the plugin's skills. Target configs are gitignored, so one person's plugins never reach anyone else's runs.

Skills reach a run through two channels, and lightsout chooses neither:

- **Owned by the repo:** anything committed in the Target repo's own `.claude/`, loaded for everyone who builds it.
- **Owned by the person:** plugins named in their Target config.

## Considered Options

- **Load the user's settings again**: rejected. It brings in every plugin, hook, global CLAUDE.md and memory, so runs would change with whatever is installed that day.
- **Ship a default skill set with lightsout**: rejected. It would push one workflow on every user.
- **Copy skills into each Target repo**: still possible through the repo channel. But for a personal workflow it puts one person's tools into a shared repo, and the copies go stale.

## Consequences

A plugin path usually contains its version, so a plugin update can leave a Target pointing at a missing folder. Loading the Target fails on a missing or relative path, so this shows up before a run starts rather than as a run without its skills.

## Per-stage settings

A Target may add `stages.seal`, `stages.build` and `stages.review`, each with an optional `model` and `plugins`. A missing setting falls back to the Target's own; a stage `plugins` list replaces the Target's list (an empty list means none). Repairs, syncing and the sealed-test loop resume the builder's session, so they use `build`. `review` covers the configured reviews and the held-PR review. lightsout still ships and recommends none.
