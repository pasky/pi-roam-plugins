# Search archived sessions

**Search messages…** in Cmd+K looks in archived sessions too. Stock Pi Roam keeps their text in its index but silently
drops their matches.

- Matches in live sessions come first, as before. Archived ones follow, marked **Archived**, up to 36 of each.
- Picking an archived match restores the session and opens it at that message. Pi Roam can't show an archived session,
  so there is no way to only peek.
- You find only sessions your own Archive list would show. A session inside an archived project isn't found: restore
  the project first.
- Cmd+K's title matches are still for live sessions only: pick **Search messages for “…”**.

It asks `pi.search`'s server-local index, which isn't a public contract. If a Pi Roam update changes it, the stock
search page answers the command again until `search-index.server.ts` is updated.
