# Rail

Sidebar tweaks for a Pi with many projects.

- **Empty projects last:** projects without live sessions (none in a project inside them either) stand below the others, by name within each group. Only the drawn order changes: Tab still goes through all of them by name.
- **Folded project status:** a folded project's row ends with its sessions' most pressing state: working, else failed, else unread, else how long ago any of them was last active. An open project shows nothing there, as its sessions do.
- **Session numbers:** every live session has a number, the same for everyone on every device. A new session gets the lowest free one; archiving or deleting a session frees its number, so a restored session may get another.
- **Jump to session by number… (`Ctrl+E`, or `Cmd+K`):** lists the numbered sessions, also those in folded projects. Typing a number goes there at once when no longer number starts with it; otherwise Enter takes the first one shown. Other text filters by session and project name. In a focused terminal `Ctrl+E` stays the terminal's. Change the key under Settings → Keyboard shortcuts.

Rows are matched by the rail's own `data-coding-*` attributes; if a Pi Roam update changes those, the rail falls back to its usual look.
