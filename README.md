# Pi Roam plugins

Personal plugins for [Pi Roam](https://pi.dev), organized as a single Chord multi-plugin repository (`chord.plugins: ["plugins/*"]`).

## Plugins

| Plugin | ID | What it does | Screenshot |
| --- | --- | --- | --- |
| [`inline-calls`](plugins/inline-calls/README.md) | `pasky.inline-calls` | Shows pi-CLI-style inline previews for `bash`, `codemode`, `edit` (with intra-line word-level diff highlights), and `write` calls right in the transcript, plus smooth full-height streaming thoughts | [![Inline tool calls screenshot](plugins/inline-calls/screenshot.png)](plugins/inline-calls/screenshot.png) |
| [`mono-prose`](plugins/mono-prose/README.md) | `pasky.mono-prose` | Renders transcript prose in Niphra Mono (`14.5px`, `1.5` line height) with dark-mode optical weights (`350`/`500`), Elanor Mint phosphor bold emphasis, muted `##` headings + hairline rule, dark-mode font antialiasing, and wide markdown tables & fenced code blocks | [![Mono prose screenshot](plugins/mono-prose/screenshot.png)](plugins/mono-prose/screenshot.png) |
| [`quiet-work`](plugins/quiet-work/README.md) | `pasky.quiet-work` | Visually separates assistant responses from intermediate work: indents thoughts under a subtle rule, frames inline tool previews into quieter cards, gently recesses thought & tool rows while keeping all answers crisp, and adds clickable scrollbar edge ticks for responses and user messages | [![Quiet work screenshot](plugins/quiet-work/screenshot.png)](plugins/quiet-work/screenshot.png) |
| [`session-summary`](plugins/session-summary/README.md) | `pasky.session-summary` | Dynamically maintains a concise one-line LLM-generated session summary as the session name (port of Pi CLI's `pi-session-summary`), with cheap model auto-detection, Cmd+K controls, and live settings | |
| [`quick-project`](plugins/quick-project/README.md) | `pasky.quick-project` | Adds a `Cmd+K` **Quick new project…** command that creates and opens a project directly from a folder path, auto-named from the folder with your default settings | — |
| [`auto-open-things`](plugins/auto-open-things/README.md) | `pasky.auto-open-things` | Automatically opens new HTML widgets, canvas boards, and markdown documents beside the chat on desktop when you view or switch back to a session | — |
| [`keyboard-flow`](plugins/keyboard-flow/README.md) | `pasky.keyboard-flow` | Keeps focus in the chat prompt when returning to the transcript, scrolls the transcript with `PageUp`/`PageDown` from the prompt, and adds a smart single-terminal toggle command | — |
| [`modes`](plugins/modes/README.md) | `pasky.modes` | Preset model + thinking modes with `Ctrl+Space` cycling across start screen/sessions/subagents, subtle composer color cues, `@mode` mentions, and subagent mode resolution | — |
| [`chip-copy`](plugins/chip-copy/README.md) | `pasky.chip-copy` | Right-click a file, session or person chip in chat to select it, so the browser's own **Copy** (or `Ctrl+C`) gives its full path or `@name` | — |
| [`compaction`](plugins/compaction/README.md) | `pasky.compaction` | Per-model compaction overrides (`reserveTokens`, `keepRecentTokens`, `backgroundTokens`) with context-window safety guards, seeded for 1M-context Codex Astra | — |
| [`tool-tweaks`](plugins/tool-tweaks/README.md) | `pasky.tool-tweaks` | Small tool-behavior tweaks: marks `read`, `edit`, and `write` as `executionMode: "sequential"` so mixed file/`bash` batches don't race while `bash`-only batches stay parallel, and defaults `pi__agent_to_agent__messages__send` to `steer: true` | — |
| [`archived-subagents`](plugins/archived-subagents/README.md) | `pasky.archived-subagents` | Quiet right-side composer footer icon + `Cmd+K` Open subagent… support when all subagents in a session are archived (leaving built-in `SubagentsBar` untouched for active subagents) | — |
| [`cache-ttl`](plugins/cache-ttl/README.md) | `pasky.cache-ttl` | Live prompt-cache TTL countdown in the composer footer plus toggleable inline notices for cache misses, cache warming, compaction costs, and reasoning drops | — |
| [`mood`](plugins/mood/README.md) | `pasky.mood` | Surfaces the model's functional emotional state via `<mood>X</mood>` tags rendered natively inline and echoed as a live composer footer badge | — |
| [`quote-react`](plugins/quote-react/README.md) | `pasky.quote-react` | Highlight text in chat to open a seamless inline reaction popup on the right that appends middle-ellipsed `> quote` + reaction blocks directly to the chat input | [![Quote react screenshot](plugins/quote-react/screenshot.png)](plugins/quote-react/screenshot.png) |
| [`rail`](plugins/rail/README.md) | `pasky.rail` | Sidebar tweaks for many projects: empty projects sort last, and a folded project shows its sessions' combined status or latest activity, and sessions are numbered, with `Cmd+E "` and a number jumping to one | — |
| [`side-agents`](plugins/side-agents/README.md) | `pasky.side-agents` | Run parallel coding sessions on the same project in isolated, reusable git worktrees (port of `pi-side-agents`), with project bootstrap/merge scripts, automatic archive/restore worktree lifecycle, and nested agent-spawned children shown with worktree number and agent id in a foldable sidebar tree | — |
| [`sticky-defaults`](plugins/sticky-defaults/README.md) | `pasky.sticky-defaults` | Automatically updates a project's (or workspace's) Session defaults model whenever a person starts a new session there with a different model or thinking level | — |
| [`subscriptions`](plugins/subscriptions/README.md) | `pasky.subscriptions` | Shows provider subscription quotas, pace/forecasts, reset timers, and prepaid balances (Codex, Radius, Anthropic OAuth, etc.) in the sidebar, footer ring, and session pane (vendored from `rcarmo/pi-roam-plugins`) | — |

## Install on a Pi

From **Settings → This Pi → Plugins → Add plugin**, enter:

```text
git:github.com/pasky/pi-roam-plugins
```

Or from the CLI:

```sh
pi-roam plugin install git:github.com/pasky/pi-roam-plugins
```

For local development, clone the repo and install the folder once:

```sh
git clone https://github.com/pasky/pi-roam-plugins ~/projects/pi-roam-plugins
pi-roam plugin install ~/projects/pi-roam-plugins
```

Adding a new folder under `plugins/<name>/` (with its own `plugin.json`) and clicking **Apply** (or running `pi-roam apply`) automatically discovers and loads it.

## Personal config (`config/`)

`config/` is my `~/.config/pi`: global `AGENTS.md`, skills (including `board`, an advisory board of models run on `pasky.side-agents` and `pasky.modes`), prompt templates and keybindings. Installing the plugins does not touch it. Files that belong to a plugin live in that plugin's folder, with a relative symlink in `config/`:

- `config/server/default/keybindings.json` → `plugins/keyboard-flow/keybindings.json`
- `config/skills/agent-setup` → `plugins/side-agents/skills/agent-setup`

To use it on a new machine, move any existing `~/.config/pi` away, then:

```sh
ln -s ~/projects/pi-roam-plugins/config ~/.config/pi
```

Edits are live as saved, and so is switching branches in this checkout. `models.json` is gitignored, since it may hold API keys and this repository is public; keep tokens out of `mcp.json` too.

## Development

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```

## License

[MIT](LICENSE)
