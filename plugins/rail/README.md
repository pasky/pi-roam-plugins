# Rail

Sidebar tweaks for a Pi with many projects.

- **Empty projects last:** projects without live sessions (none in a project inside them either) stand below the others, by name within each group. Only the drawn order changes: Tab still goes through all of them by name.
- **Emptied projects fold:** when a project's last live session is archived or deleted, the project folds. Open it again by hand; starting a session in it opens it too.
- **Folded project status:** a folded project's row ends with its sessions' most pressing state: working, else failed, else unread, else how long ago any of them was last active. An open project shows nothing there, as its sessions do.
- **Session numbers:** every live session has a number, the same for everyone on every device, in the column of the project folders' icons. A new session gets the lowest free one; archiving or deleting a session frees its number, so a restored session may get another.
- **Jump to session by number:** `Cmd+E "` (`Ctrl+E "` off a Mac), then the number. Nothing opens; the numbers turn bold while digits are awaited. It goes there once no longer number starts with what was typed, else on Enter; Esc, any other key or a click cancels. The sidebar unfolds the session's project and scrolls to its row. Off a Mac, a focused terminal keeps `Ctrl+E`. Change the key under Keyboard shortcuts.

Rows are matched by the rail's own `data-coding-*` attributes; if a Pi Roam update changes those, the rail falls back to its usual look.
