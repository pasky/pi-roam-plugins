# Mood indicator

A Pi Roam port of Pasky's Pi CLI mood extension. The agent can mark a change of mood with an emoji in its reply. The latest one appears in the dock row above the composer (to the right of the session summary and left of the cache countdown and Share), including in subagent panes. These are markers the model writes, not a separate inference or a measurement.

## Switch the prompt on or off

**Global → Mood indicator → Settings → Ask for mood markers** is on by default. Use **Override here** to choose a different setting for a workspace or session. The nearest readable configuration controls the `mood_indicator` prompt section on each request. Turning it off stops asking for markers; it does not erase existing ones.

## Rendering

- The prompt asks for `[<mood>🤔</mood>]` on the same line as the surrounding prose, without italics (slanted color emoji render poorly). Roam's own Markdown renderer holds back the incomplete marker while streaming and renders the complete one upright as [🤔]. Bare `<mood>🤔</mood>` also works, but displays as an unbracketed emoji. Spacing and paragraph placement depend on the model following the formatting instruction.
- Pi Roam 1.12 exposes the finished answer's footer but not an assistant-body renderer. The plugin leaves the transcript, Markdown engine and message signatures untouched. Copy, Quote and plain-text views retain the model's source, including tags. There are no transcript style overrides to conflict with `pasky.mono-prose` or `pasky.quiet-work`.
- The footer reads the live assistant message, falling back to the latest marker in the conversation's current window of committed entries. It recognizes complete tags and CLI-style `*[🤔]*` markers in assistant text and non-redacted thinking, ignoring user messages and tool output. No marker means no badge. No extra model requests or stored conversation data are needed.
