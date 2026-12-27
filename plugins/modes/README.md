# Modes

Preset model + thinking modes for Pi Roam (inspired by Pi CLI's [`pi-amplike`](https://github.com/pasky/pi-amplike)), with `Ctrl+Space` cycling, subtle composer color cues, `@mode` mentions, and subagent mode resolution.

## Features

- **Configuration Thing (`pasky.modes.modes`)**: seeded once at **Global**, overridable per workspace or project (`Override here`). Each mode stores a name, a Pi Roam `ModelChoice` (`provider`, `model`, `thinking`), an optional subtle composer box tint (`mint`, `blue`, `violet`, `amber`, `rose`, `cyan`, `emerald`, `slate`), and a **Cycle (`Ctrl+Space`)** toggle.
- **Works everywhere a composer lives**: New session start screen, Main session chats, and Subagent panes (via a tiny headless bridge over `ModelCommands`, leaving `ModelPicker` and `Composer` untouched).
- **Composer footer pill & subtle box tint**: shows the active mode name (or `custom` if manually diverged) right before the model picker, and softly tints the composer box border/fill to match the active mode.
- **Save current as mode…**: click the mode pill in any composer footer to switch modes, save/update the current model+thinking as a named mode, or jump straight to **Configure modes…**.
- **Keyboard shortcuts & `Cmd+K`**:
  - **`Ctrl+Space`** — **Cycle mode** (cycles through modes with **Include in Ctrl+Space cycle** enabled; rebindable in **Settings → Keyboard shortcuts**).
  - **Select mode…** and **Configure modes…** in `Cmd+K`.
- **Subagent & agent support**:
  - Contributes a compact `<modes>` prompt section listing configured mode names and a Code Mode namespace `pasky__modes__modes` (`get`, `list`).
  - `pasky__modes__modes__get({ mode })` resolves a mode name to `{ provider, model, thinking }` (or throws with available mode names if unknown — never silently falling back) so the agent can spawn subagents via `pi__subagents__tools__spawn({ ..., model })` in a single Code Mode turn.
  - **`@mode` mentions**: type `@deep` / `@oracle` / etc. in the composer to autocomplete mode chips that expand inline to `{ provider, model, thinking }`.
