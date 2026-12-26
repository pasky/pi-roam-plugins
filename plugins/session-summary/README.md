# Session summary

Port of Pi CLI's [`pi-session-summary`](https://github.com/pasky/pi-session-summary) plugin for Pi Roam.

Dynamically maintains a concise one-line LLM-generated summary for each session and sets it as the **session name**, keeping your session list, tabs, and Cmd+K **Switch session…** clean and up to date as conversations evolve.

## How it works

- Hooks main-conversation run completion (`GenerationTask.onRunEnd`, ignoring subagents) on each session worker.
- Auto-detects the cheapest available summary model in priority order:
  1. `openai-codex/gpt-5.6-luna`, `openai-codex/gpt-6-luna` (covered by ChatGPT subscription; other Codex models are never auto-selected)
  2. `gpt-5.4-nano`, `gpt-5.4-mini`
  3. `gemini-3.1-flash-lite`, `gemini-3-flash-preview`, `gemini-3.8-flash`
  4. `claude-haiku-4-5`, `claude-haiku-4.5`
  5. `gpt-5.6-luna` (e.g. via Radius)
- Automatically skips a failing auto-detected model for the rest of the worker's session and falls back to the next candidate.
- Uses incremental updates by default (repeating the previous summary verbatim unless something material changed), and triggers a full re-summary once conversation tokens grow past `resummarizeTokenThreshold` (default `40k`).
- Respects deliberate manual renames once the plugin has named a session (configurable; run **Update session summary** to resume).

## Commands (`Cmd+K`)

| Command | Description |
| --- | --- |
| **Update session summary** | Force an immediate summary update for the current session, bypassing debounce and manual-rename pause. |
| **Reset session summary** | Clear accumulated summary state and restore the session name to its first message. |
| **Session summary status…** | View the active summary model, LLM call count, token usage, estimated cost breakdown, turns since update, and last error. |

## Settings

- **Settings → Your preferences → Session summary**: enable/disable automatic summaries, toggle manual-rename protection, pin an explicit provider/model (or leave blank for auto-detect), and tune debounce interval, re-summarize threshold, and max tokens.
- **Settings → Preferences → Session summary → Summary bar above composer**: shows the dimmed session summary on the left side above the chat box, across from Add people (on by default).
