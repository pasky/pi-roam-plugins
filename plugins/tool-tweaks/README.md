# Tool tweaks

Small opinionated tool-behavior wraps for Pi Roam (`pasky.tool-tweaks`), generalizing `pasky.sequential-file-tools`.

## What it does

1. **Sequential file tools** (port of Pi CLI's `sequential-file-tools.ts`): marks `read`, `edit`, and `write` with `executionMode: "sequential"` so mixed file/`bash` tool batches in a single assistant message execute in order instead of racing (`bash`-only batches remain parallel).
2. **Agent-to-agent `steer: true` by default**: wraps `pi__agent_to_agent__messages__send` so `steer` defaults to `true` when omitted (injecting at the target session's next `postTools` boundary rather than queuing behind its entire multi-step run). Pass `steer: false` explicitly to wait for the target run to finish (`followUp`).

## How it works

Contributes a worker `HarnessPlugins` extension whose `wraps` adjust `read`/`edit`/`write` (`executionMode: "sequential"`) and `pi__agent_to_agent__messages__send` (`prepareArguments` + tool/parameter descriptions) without replacing underlying permissions, schemas, or renderers. Wraps for tools that aren't active in a session safely no-op.
