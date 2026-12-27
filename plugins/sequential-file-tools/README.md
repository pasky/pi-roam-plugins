# Sequential file tools

Port of Pi CLI's `sequential-file-tools.ts` extension for Pi Roam (`pasky.sequential-file-tools`).

## Why

Pi Roam runs the tool calls of one assistant message concurrently by default unless any call in the batch belongs to a tool with `executionMode: "sequential"`, in which case the whole batch runs in order.

Models frequently batch dependent calls such as:
- `bash` (creates or modifies a file) + `read`
- `edit` + `bash` (runs tests)
- `write` + `read`

Without sequential execution on file tools, those calls race.

## How it works

Contributes a worker `HarnessPlugins` extension whose `wraps` set `executionMode: "sequential"` on `read`, `edit`, and `write` without replacing their schemas, permissions, or renderers. `bash`-only batches remain parallel.
