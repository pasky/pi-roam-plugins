# Rail

Sidebar tweaks for a Pi with many projects.

- **Empty projects last:** projects without live sessions (none in a project inside them either) stand below the others, by name within each group. Only the drawn order changes: Tab still goes through all of them by name.
- **Folded project status:** a folded project's row ends with its sessions' most pressing state: working, else failed, else unread, else how long ago any of them was last active. An open project shows nothing there, as its sessions do.

Rows are matched by the rail's own `data-coding-*` attributes; if a Pi Roam update changes those, the rail falls back to its usual look.
