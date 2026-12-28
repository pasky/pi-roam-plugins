# Keep warm

Switching back to a session shows its text at once. (`pasky.keep-warm`)

Pi Roam lets go of a session 30 seconds after you leave it. Coming back then takes several round trips and a download of its newest 50 entries before any text shows, up to a second on a slow connection. After 5 minutes the session's worker process stops too and has to start again.

This plugin keeps the last 10 sessions you visited in this page connected. On return the whole screen is drawn from memory: the text, the composer, the model picker, what other plugins add. A session you archive is let go of.

- **Cost:** each kept session keeps its worker running, about 60 to 105 MB on the server, for as long as the page is open, and its loaded text in the browser's memory.
- **Traffic:** an idle session sends next to nothing, but a kept one that works in the background sends its answers and tool output to the page. So one that goes on working for 3 minutes unseen is let go of, and loaded again in the background once it is done. Until then, switching to it loads as without the plugin.
- **Not covered:** the first visit after a page load, and sessions visited longer ago than the last 10.

`KEEP_WARM_BASELINE=1` runs the page test without the plugin and `KEEP_WARM_REAL=1` waits the real 30 seconds; both print how long the return took at 100 ms round trips.

## How it knows what to keep

The page asks for some 30 things to draw a session. The plugin notes them as they are asked for while you are there, and keeps those that belong to that session. It never keeps what says you are looking at the session, so others don't see you in all ten. Pi Roam has no API for this: the plugin looks on at the page's own `hold` calls. If an update breaks that, only the text is kept.
