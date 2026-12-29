# Search archived sessions

Cmd+K, and the sidebar's search button that opens it, find archived sessions too. Stock Pi Roam finds only live ones.

- **By name:** as you type, archived sessions show among the results, marked **Archived**, just below live ones that
  match as well.
- **By message:** **Search messages for “…”** looks in archived sessions too. Each session's best match comes before any
  session's second, live and archived taking turns, so one chat full of the word doesn't hide the rest.
- Picking an archived session restores and opens it, at the message if you picked one. Pi Roam can't show an archived
  session, so there is no way to only peek.
- You find only sessions your own Archive list would show. A session inside an archived project isn't found: restore
  the project first.

The message search asks `pi.search`'s server-local index, which isn't a public contract. If a Pi Roam update changes it,
the stock search page answers the command again until `search-index.server.ts` is updated; names keep working.
