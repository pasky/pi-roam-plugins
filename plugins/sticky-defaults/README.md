# Sticky session defaults

Automatically updates a project's (or workspace's) **Session defaults** model whenever a person starts a new session there with a different model or thinking level.

## Why

In Pi Roam, every project carries its own fixed `Session defaults` thing (to hold its folder), which snapshots the global default model when the project is created. Switching your daily-driver model normally requires updating each project's defaults manually.

With `pasky.sticky-defaults`, the first time you start a new session in a project with model B (via the model picker or `pasky.modes` `Ctrl+Space`), that project's `Session defaults` model automatically updates to B — so every subsequent new session in that project starts on B too.

## Behavior & safeguards

- **New person-started sessions only:** Runs once on the very first turn of the main conversation when the initial input is authored by a person (`author.kind === "person"`).
- **Mid-session switches stay local:** Switching models on turn 2+ of an existing session does not overwrite the project default.
- **Agent-spawned sessions ignored:** Child sessions spawned by agents (e.g. `pasky.side-agents` or `pi.agent-to-agent`) have `author.kind === "agent"` and never clobber your project defaults.
- **Permission-checked:** Verifies the starting person has `edit` permission on the target `Session defaults` thing where it lives before updating it.
- **Model only:** Updates only `model` (provider, model ID, thinking level) via `setFields`, leaving `location`, `shared`, and `opensWith` untouched.
- **Zero latency:** Syncs asynchronously without blocking the first LLM request.
