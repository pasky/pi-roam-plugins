# Work times

Shows how long things took and when they happened, right in the transcript (`pasky.work-times`).

![Two tool calls with their durations, one still counting, and dim timestamps in the left margin](../../docs/times.png)

- **Tool call durations:** at the end of each call's line, counting up while it runs. Pi Roam times whole runs itself, so this adds to the rows of single calls: detail level 4 (Every step), and at lower levels the calls that get a row of their own.
- **A line of several steps times the step it shows:** the command running, or the message being thought or written. Nothing while a call waits or the line only says "Working…".
- **Once over, it shows `Total`:** from the start of its first step to the end of its last. Hover or focus shows what that was spent on: thinking and writing, tool calls (overlapping ones counted once), and other (the gaps between).
- **Timestamps in the margin:** when each message, thought, tool call and answer happened, very dimly left of the text. The date stands above the first one of another day. Where the margin is slim they show hours and minutes, in small print where there is none; on a phone they are gone. They can't be selected or copied.

Both kinds have a switch (the working line goes with the durations) in **Settings → Transcript**.

## What the times mean

- A row's time is when it began: a line of several steps by its first step, an answer by its message (Pi Roam doesn't record when the text itself began, nor when thinking ended, so a message's time isn't split).
- A line whose last thought led straight into an answer counts that whole message, writing the answer included.
- A finished call's duration is the one Pi Roam measured. A running one counts from when the page saw it start; after a reload, from the end of the message that asked for it, or not at all if it may have waited for another call.
- A line whose first steps aren't loaded shows no total.

## How it works

An unseen composer part reads the conversation's entries and writes the times onto the transcript's rows as attributes, which CSS draws. Rows older than the live window get theirs from pages of entries asked for as they show. A person who may not send has no composer, and so sees no times.
