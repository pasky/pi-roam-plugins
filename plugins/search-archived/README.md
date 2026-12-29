# Search archived sessions

Cmd+K, and the sidebar's search button that opens it, find archived sessions too. Stock Pi Roam finds only live ones.

- **By name:** as you type, the best 5 archived sessions show among the results as **Restore: …**, below live ones that
  match as well. **All archived sessions named “…”** lists every match with when it was archived, up to 200.
- **By message:** **Search messages for “…”** ranks live and archived sessions together by relevance, each session's best
  match before any session's second, so one chat full of the word doesn't hide the rest. At most 100 messages; the line
  above them says how many are shown, from how many sessions, and whether there may be more.
- Picking an archived session restores and opens it, at the message if you picked one. Pi Roam can't show an archived
  session, so there is no way to only peek. Going back while it restores leaves you where you went.

What it doesn't find, or say:

- Sessions inside an archived project: restore the project first.
- Messages Pi Roam hasn't indexed: it indexes a session only while its worker runs.
- That Pi Roam's own list of live names stops at 20.
- Access: you find archived sessions your own Archive list would show. A role taken from you on only the agent inside a
  session can't be checked while it is archived.

The message search asks `pi.search`'s server-local index, and marks matches as it does; neither is a public contract. If
a Pi Roam update changes the index, the stock search page, live sessions only, silently answers the command again until
`search-index.server.ts` is updated; names keep working.
