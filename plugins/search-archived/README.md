# Search archived sessions

Cmd+K, and the sidebar's search button that opens it, find archived sessions too. Stock Pi Roam finds only live ones.

- **By name:** as you type, the best 5 archived sessions show among the results as **Restore: …**, below live ones that
  match as well. **All archived sessions named “…”** lists every match with when it was archived.
- **By message:** **Search messages for “…”** ranks live and archived sessions together by relevance, each session's best
  match first, so one chat full of the word doesn't hide the rest (as far as it gets: where a word is all over
  hundreds of sessions, some are left out, and it says so). At most 100 messages; the line
  above them says how many are shown, from how many sessions, and whether there may be more.
- Picking an archived session restores and opens it, at the message if you picked one. Pi Roam can't show an archived
  session, so there is no way to only peek. Going back while it restores leaves you where you went.

What it doesn't find, or say:

- Sessions inside an archived project: restore the project first.
- Messages Pi Roam hasn't indexed: it indexes a session only while its worker runs.
- That Pi Roam's own list of live names stops at 20.
- Archived messages for anyone but an owner of the Pi: whether others may read an archived session's chat can't be
  checked, so they keep the stock message search. Names they find as their own Archive list shows them.

The message search asks `pi.search`'s server-local index, and marks matches as it does; neither is a public contract. If
a Pi Roam update changes the index, the stock search page, live sessions only, silently answers the command again until
`search-index.server.ts` is updated; names keep working.
