# Keep warm

Switching back to a session shows its text at once. (`pasky.keep-warm`)

Pi Roam lets go of a session 30 seconds after you leave it. Coming back then takes several round trips and a download of its newest 50 entries before any text shows, up to a second on a slow connection. After 5 minutes the session's worker process stops too and has to start again.

This plugin keeps the last 10 sessions you visited in this page connected. On return their text is drawn from memory and what is new follows. A session you archive is let go of.

- **Cost:** each kept session keeps its worker running, about 60 to 105 MB on the server, for as long as the page is open.
- **Not covered:** the first visit after a page load, and sessions visited longer ago than the last 10.

`KEEP_WARM_BASELINE=1` runs the page test without the plugin and `KEEP_WARM_REAL=1` waits the real 30 seconds; both print how long the return took at 100 ms round trips.
