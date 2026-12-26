# Keyboard flow

Improves keyboard-first navigation inside Pi Roam sessions:

- **Always-focused chat prompt:** Whenever focus lands on the transcript pane (for example via pane-focus keys, closing a terminal/side pane, or clicking non-interactive space in the transcript without selecting text), focus automatically moves straight into the chat composer prompt. Drag-selecting text to copy and clicking links, buttons, or disclosures still work normally.
- **PageUp / PageDown from the chat prompt:** Pressing `PageUp` or `PageDown` while typing in the chat prompt scrolls the transcript backlog directly without leaving the prompt (unless a suggestion/mention listbox is open).
- **Smart single-terminal toggle (`pasky.keyboard-flow.toggle-terminal`):** Opens and focuses the session’s Terminals pane, automatically spawning a shell if no terminal exists yet; if focus is already inside the Terminals pane, jumps straight back to the chat prompt.
- **Focus chat prompt (`pasky.keyboard-flow.focus-prompt`):** Jumps directly from any side pane back into the chat prompt.

## Suggested `keybindings.json`

```jsonc
{
	"pasky.keyboard-flow.toggle-terminal": { "add": ["mod+e -"] }
}
```
