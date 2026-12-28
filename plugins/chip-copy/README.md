# Chip copy

Makes the file, session and person chips in chat copyable on their own. (`pasky.chip-copy`)

- **Right-click a chip**, then pick **Copy** in the browser's menu or press `Ctrl+C` / `Cmd+C`: a file gives its full path, anything else its `@name`. A left click still opens it and a drag still drags it.
- A file chip inside a longer selection is highlighted with the text around it. (Pi Roam always copied it; it just didn't look selected.)

## Why

Pi Roam draws chips as draggable buttons and links. Browsers start no text selection on those, so a chip alone, such as one filling a list item or table cell, could not be selected or copied. Plain hyperlinks would behave the same, and their "Copy link address" would give a Pi Roam address, not the path. What ends up on the clipboard is still written by Pi Roam's own copy handler; the plugin only makes the selection.
