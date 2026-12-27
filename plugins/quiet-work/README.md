# Quiet work

Separates assistant responses from intermediate tool calls and thinking traces in Pi Roam transcripts without decorating or boxing the answers themselves:

- **Indented thoughts:** committed (`ThoughtRow`) and streaming thoughts sit under a subtle vertical rule with softer secondary ink instead of sharing the flush-left margin of answers.
- **Framed inline tool previews:** `pasky.inline-calls` previews (`bash`, `codemode`, `edit`, `write`) sit in quiet surface-bordered cards with calmer ticker verbs and softened syntax saturation until hovered, paired tightly with their step line above.
- **Gentle work recess:** thought and tool rows step back slightly (`opacity: 0.85` → `1` on hover/focus). Both intermediate (`note`) and final (`final`) assistant responses stay untouched at full contrast.
- **Scrollbar edge tick:** a clickable Elanor Mint tick overlaid directly on the existing transcript scrollbar edge marks the latest final response and smoothly jumps to its start (also available via `Cmd+K` → **Jump to start of last response**).

## Preferences (`Settings → Transcript`)

- **Quiet work** (`pasky.quiet-work.enabled`, default `on`) — master toggle for indented thoughts and framed tool previews (also in `Cmd+K` → **Toggle quiet work**).
- **Gently recess work rows** (`pasky.quiet-work.recess`, default `on`) — subtle opacity softening on thought and tool rows until hovered.
- **Last response edge tick** (`pasky.quiet-work.edge-tick`, default `on`) — clickable mint tick on the scrollbar edge marking the latest final model response.
