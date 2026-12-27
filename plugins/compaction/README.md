# Compaction policy

Per-model automatic compaction overrides (`reserveTokens`, `keepRecentTokens`, `backgroundTokens`, `enabled`) for Pi Roam (`pasky.compaction`), mirroring Pi CLI's `settings.json` `compaction.modelOverrides`.

## Features

- **Configuration Thing (`pasky.compaction.policy`)**: seeded at **Global** with `openai-codex/gpt-6.3-astra` → `reserveTokens: 550000` (so against a 1.05M window, compaction triggers around ~500k tokens instead of ~1.03M). Overridable per workspace or project.
- **Human-readable matching**: match models by `provider-slug/model` (e.g. `openai-codex/gpt-6.3-astra`), `provider-uuid/model`, or bare `model` id, with optional trailing `*` wildcards. Automatically resolves to Durable's real `<provider-thing-uuid>/<model-id>` keys via `SessionModels`.
- **Context-window safety guard**: skips any `reserveTokens` override that would leave fewer than 64k active tokens (or `<= keepRecentTokens`), so switching to a smaller-window provider (such as 272k Radius `gpt-6.3-astra`) never triggers negative-threshold compaction loops.
- **Code Mode tools**: `pasky__compaction__policy__get` inspects the active rules and per-model resolution diagnostics; `pasky__compaction__policy__set` updates the policy (requires Admin).
