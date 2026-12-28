# Quote react

![Quote react in action](screenshot.png)

Highlight any passage in chat to open a seamless reaction popup on the right (in the transcript's right margin on wide panes, its first quoted line level with the first selected one, or aligned to the right just below/above the selection in narrow/split panes).

## Usage

1. Highlight any text in a session or subagent transcript.
2. Either **start typing directly** (without clicking) or click into the popup box on the right.
   - `Ctrl+C` / `Cmd+C` continues to copy the selected text natively because focus is not stolen until you click or type.
3. Press **Enter** to append a formatted quote + reaction block to the end of the current chat input:

```markdown
> We should store the cache TTL per-provider … fall back to the default 5-minute window.
Let's make the default configurable per provider too.
```

   The block ends with a newline, and the chat input scrolls to the bottom.

4. Keep reading and highlighting additional points — each reaction appends cleanly separated by a blank line so you can gather point-by-point design feedback into one reply.
   - **Shift+Enter** adds a newline inside the reaction box.
   - **Escape** dismisses the popup without touching the chat input.
   - Long selections (> 280 chars) are automatically normalized to one line and middle-ellipsed (` … `) at clean word boundaries. The popup shows the quote exactly as it will be inserted.
