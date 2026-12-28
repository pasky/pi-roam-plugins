# Work times

Shows how long things took and when they happened, right in the transcript (`pasky.work-times`).

![Two tool calls with their durations, one still counting, and dim timestamps in the left margin](../../docs/times.png)

- **Tool call durations:** at the end of each call's line, counting up while it runs. Pi Roam times whole runs itself, so this adds to the rows of single calls: detail level 4 (Every step), and at lower levels the calls that get a row of their own.
- **The working line counts the whole turn:** from the message that began it, through all its steps, notices, messages sent into it, compactions and page reloads. Pi Roam's own count starts over with each new line. A run's line that is over still shows that run's own time.
- **Timestamps in the margin:** when each message, thought, tool call and answer happened, very dimly left of the text. The date stands above the first one of another day. Where the margin is slim they show hours and minutes, in small print where there is none; on a phone they are gone. They can't be selected or copied.

Both kinds have a switch (the working line goes with the durations) in **Settings → Transcript**.

## What the times mean

- A thought and a tool call show when they started. An answer's text shows when its message started or, when a thought came before it, when the message was complete: Pi Roam doesn't record when the text itself began.
- A finished call's duration is the one Pi Roam measured. A running one counts from when the page saw it start; after a reload, from the end of the message that asked for it, which is too early if it waited for another call.
- At lower detail levels, a run's line shows when its last step started.

## How it works

An unseen composer part reads the conversation's entries and writes the times onto the transcript's rows as attributes, which CSS draws. Rows older than the live window get theirs from pages of entries asked for as they show. A person who may not send has no composer, and so sees no times.
