# Inline tool calls

Shows pi-CLI-style inline previews for `bash`, `codemode`, `edit`, and `write` tool calls directly in the Pi Roam transcript instead of collapsing them behind a single-line header.

![Inline tool calls preview](screenshot.png)

## What it does

- **`bash`**: renders the full `$ <command>` and the last **8** lines of output inline right beneath the step line (clickable `file:line` links, copy button, error/exit diagnostics, **Show all**, and **No wrap / Wrap** toggle).
- **`codemode`**: renders the script source (syntax-highlighted JS, first **8** lines), a compact list of nested tool calls with status dots and timings, and the script output.
- **`edit`**: renders the syntax-highlighted green/red diff inline (first **25** lines by default) with **intra-line word-level diff highlighting** and clickable line numbers once done.
- **`write`**: renders the syntax-highlighted file content inline (first **25** lines by default).
- **Wrap by default, optional nowrap + smart widening**: tool call previews wrap cleanly inside the text column by default, with a per-block **No wrap / Wrap** toggle (and a global preference). When **No wrap** is active and visible lines exceed the text column, the block widens symmetrically just enough to fit (up to the full pane width minus padding, then scrolls horizontally).
- **Smooth streaming thoughts**: uncaps Elanor's 5-line streaming thought viewport so thinking traces stream smoothly to their full height instead of jumping open when a turn commits.
- **Settings → Transcript**: configure **Inline bash & script lines** (5/8/12/20), **Inline edit & write lines** (12/25/40/80), and **Wrap long lines in tool previews** (On/Off).
