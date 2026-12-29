# Keyboard flow

Improves keyboard-first navigation inside Pi Roam sessions:

- **Always-focused chat prompt:** Whenever focus lands on the transcript pane (for example via pane-focus keys, closing a terminal/side pane, or clicking non-interactive space in the transcript without selecting text), focus automatically moves straight into the chat composer prompt. Drag-selecting text to copy and clicking links, buttons, or disclosures still work normally.
- **Back to the terminal after copying:** selecting text in a terminal takes the keyboard off it in Pi Roam; copying the text, or typing, puts it back.
- **PageUp / PageDown & ArrowUp / ArrowDown from the chat prompt:** Pressing `PageUp` or `PageDown` while typing in the chat prompt scrolls the transcript backlog directly without leaving the prompt (unless a suggestion/mention listbox is open), notifying the list as a reader scroll so scrolling to the bottom re-engages follow-the-end mode and scrolling near the top loads earlier messages. Pressing `ArrowUp` when the caret is at the very beginning of the chatbox (or `ArrowDown` at the very end) smoothly scrolls the transcript line by line.
- **Jump between responses (`pasky.keyboard-flow.previous-response`, `pasky.keyboard-flow.next-response`):** Steps up to the start of the previous assistant response (automatically drawing/fetching earlier `PlainList` batches past `KEEP_ROWS` when tool-heavy turns separate responses), or down to the next response and back to the bottom (re-engaging follow mode).
- **Smart single-terminal toggle (`pasky.keyboard-flow.toggle-terminal`):** Opens and focuses the session’s Terminals pane, automatically spawning a shell if no terminal exists yet; if focus is already inside the Terminals pane, jumps straight back to the chat prompt.
- **Focus chat prompt (`pasky.keyboard-flow.focus-prompt`):** Jumps directly from any side pane back into the chat prompt.

## Keys

Defaults, declared in `commands.ts` and rebindable in **Settings → Keyboard shortcuts**:

| Command | Keys |
| --- | --- |
| `toggle-terminal` | `mod+e -` |
| `previous-response` | `mod+e p`, `alt+pageUp` |
| `next-response` | `mod+e n`, `alt+pageDown` |

`keybindings.json` here holds the matching remaps of Pi Roam's own commands (pane and tab keys moved from `mod+;` to `mod+e`, session and terminal keys). Installing the plugin does not apply it: link or merge it into `~/.config/pi/server/default/keybindings.json`, as this repository's `config/` does.
