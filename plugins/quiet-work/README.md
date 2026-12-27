# Quiet work

Separates assistant responses from intermediate tool calls and thinking traces in Pi Roam transcripts without decorating or boxing the answers themselves:

![Quiet work before and after](screenshot.png)

- **Indented thoughts:** committed (`ThoughtRow`) and streaming thoughts sit under a subtle vertical rule with softer secondary ink, and Elanor's permanent grey bar behind open `Thought` headers is removed (hover highlight stays intact).
- **Flat recessed inline tool cards:** `pasky.inline-calls` previews (`bash`, `codemode`, `edit`, `write`) sit in single flat bordered cards (cool-neutral `oklch(95.5%)` cards with `oklch(93.5%)` headers in light mode; deep surface cards in dark mode — no box-inside-a-box) with their step header fused cleanly on top when aligned, calmer ticker verbs, and softened syntax contrast until hovered.
- **Gentle work recess:** thought and tool rows step back slightly (`opacity: 0.76` in light mode, `0.85` in dark mode → `1` on hover/focus). Both intermediate (`note`) and final (`final`) assistant responses stay untouched at full contrast.
- **Scrollbar response ticks:** clickable ticks overlaid directly on the existing transcript scrollbar edge mark all final responses (Elanor Mint), intermediate responses (soft blue), and user messages (subtle neutral ticks).

## Preferences (`Settings → Transcript`)

- **Quiet work** (`pasky.quiet-work.enabled`, default `on`) — master toggle for indented thoughts and flat framed tool cards (also in `Cmd+K` → **Toggle quiet work**).
- **Gently recess work rows** (`pasky.quiet-work.recess`, default `on`) — subtle opacity softening on thought and tool rows until hovered.
- **Scrollbar response ticks** (`pasky.quiet-work.edge-tick`, default `on`) — clickable ticks on the scrollbar edge for all final responses, intermediate responses, and user messages.
