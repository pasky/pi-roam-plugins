# Mono prose

Renders Pi Roam transcript messages in **Niphra Mono** (already bundled with Pi Roam) while keeping the rest of the UI chrome in Niphra Sans. (`pasky.mono-prose`)

![Mono prose before and after](screenshot.png)

## What it does

- **Monospace transcript prose:** `Niphra Mono` at `14.5px` (`0.90625rem`, so `Cmd +` / `Cmd -` scaling keeps working) and `1.5` line height.
- **Light-mode optical tuning:** `350` charcoal body at `oklch(28% 0 0)`, `700` bold emphasis in **Dark Forest** (`oklch(31% 0.06 158.68)`), deep-ink headings with muted `##` prefixes (`oklch(68% 0 0)`), and an optional warm paper canvas (`oklch(98.6% 0.005 85)`).
- **Dark-mode optical tuning:** counters dark-mode halation with `350` body weight at `oklch(84% 0 0)` and `500` bold emphasis in **Elanor Mint** (`oklch(88% 0.075 158.68)`) with an optional subtle CRT phosphor micro-glow.
- **Markdown-native headings:** compact mono headings with muted `#` / `##` / `###` prefixes and a hairline rule under `#` / `##` headings.
- **Tuned prose canvas:** optionally uses warm paper (`oklch(98.6% 0.005 85)`) in light mode and deeper `oklch(18% 0 0)` canvas / `oklch(16% 0 0)` surface in dark mode.
- **Wide tables & code blocks:** lets wide markdown tables and fenced code blocks in assistant answers expand symmetrically past the text column up to the full conversation pane width minus padding, with a per-column preferred width cap (`clamp(34ch, 25cqi, 50ch)`) so prose-heavy tables stay proportional while unbreakable tokens and wide images still expand their column cleanly.
- **Wrap toggle on code blocks:** code blocks in answers with lines longer than the text column get a **Wrap lines** button beside Copy. Wrapped, the block stays inside the column.
- **Transcript column width:** widens the centered conversation column (prose and composer) to a Wikipedia-style `60rem` (`960px`) measure by default, with `Wide (1120px)` and `Default (768px)` options, leaving Settings and People modals untouched. In a widened column, other agents' reports take up to 85% of it instead of Pi Roam's 480px; people's messages stay compact.
- **Shorter chat input:** the message field in a session grows to at most 5 lines (Pi Roam's default is 10), then scrolls. Always on, even when **Mono prose** is off; the start screen keeps the default.

## Settings & command

All options live under **Your settings → Preferences → Transcript**:

- **Mono prose** (`On` / `Off`) — also toggleable anytime from the command palette via **Toggle mono prose**
- **Mono prose headings** (`Muted ## + hairline rule` / `Muted ## prefixes` / `Clean`)
- **Mint phosphor glow on bold** (`On` / `Off`)
- **Tuned prose canvas** (`On` / `Off`)
- **Dark-mode font antialiasing** (`On` / `Off`) — applies `-webkit-font-smoothing: antialiased` / `-moz-osx-font-smoothing: grayscale` in dark mode even when **Mono prose** is off
- **Wide tables & code blocks** (`On` / `Off`) — lets wide markdown tables and fenced code blocks in answers expand up to the full pane width minus padding, even when **Mono prose** is off
- **Wrap long lines in code blocks** (`Off` / `On`) — the default for code blocks in answers; each block's own toggle overrides it, even when **Mono prose** is off
- **Transcript column width** (`Wikipedia (960px)` / `Wide (1120px)` / `Default (768px)`) — widens the centered conversation column (prose and composer), even when **Mono prose** is off
