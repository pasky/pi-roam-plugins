# Mono prose

Renders Pi Roam transcript messages in **Niphra Mono** (already bundled with Pi Roam) while keeping the rest of the UI chrome in Niphra Sans. (`pasky.mono-prose`)

![Mono prose before and after](screenshot.png)

## What it does

- **Monospace transcript prose:** `Niphra Mono` at `14.5px` (`0.90625rem`, so `Cmd +` / `Cmd -` scaling keeps working) and `1.5` line height.
- **Dark-mode optical tuning:** counters dark-mode halation with `350` body weight at `oklch(84% 0 0)` and `500` bold emphasis in **Elanor Mint** (`oklch(88% 0.075 158.68)`) with an optional subtle CRT phosphor micro-glow.
- **Markdown-native headings:** compact mono headings with muted `#` / `##` / `###` prefixes and a hairline rule under `#` / `##` headings.
- **Deeper dark canvas:** optionally steps the dark canvas to `oklch(18% 0 0)` and surface to `oklch(16% 0 0)`.

## Settings & command

All options live under **Your settings → Preferences → Transcript**:

- **Mono prose** (`On` / `Off`) — also toggleable anytime from the command palette via **Toggle mono prose**
- **Mono prose headings** (`Muted ## + hairline rule` / `Muted ## prefixes` / `Clean`)
- **Mint phosphor glow on bold** (`On` / `Off`)
- **Deeper dark canvas** (`On` / `Off`)
- **Dark-mode font antialiasing** (`On` / `Off`) — applies `-webkit-font-smoothing: antialiased` / `-moz-osx-font-smoothing: grayscale` in dark mode even when **Mono prose** is off
