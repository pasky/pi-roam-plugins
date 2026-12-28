# Cache TTL and notices

An idle prompt-cache countdown in the dock row above the composer (to the right of the session summary and mood indicator, left of Share), plus inline transcript notices in chat for cache misses, cache warming, compaction costs, and dropped reasoning. Works per conversation, including subagents.

**Settings → Your preferences → Preferences → Prompt cache and notices** has five independent switches, all on by default. These affect only what you see. The plugin never sends a keep-warm request, changes provider settings, or adds anything to the model's prompt context (inline notices are passive non-model transcript entries).

## What the numbers mean

- **Cache countdown.** For a completed assistant request, count from `AssistantMessage.timestamp` (request start). The worker samples the model's `promptCache` and the held model provider's `promptCache.retention` at dispatch, with a response-hook fallback for APIs without a payload hook. Roam passes this setting explicitly, not the CLI's `PI_CACHE_RETENTION`. Use the selected short/long lifetime in seconds, falling back to short. Without explicit tiers, Anthropic gets 5 minutes. Gemini gets **~3 minutes from response end** (`timestamp + durationMs`, or start if duration is unavailable). That is an empirical heuristic, not a Google guarantee. Other unknown lifetimes show nothing. The footer rounds up in 30-second steps, then seconds for the last minute. It hides during a run or compaction, on a model change and at expiry. A context reset or placed summary clears the countdown: Durable's own summary request specifies `cacheRetention: "none"`.
- **Cache misses.** Mirrors Pi CLI's `core/cache-stats` and interactive notice filter. Compare the smaller of the two consecutive prompt sizes (`input + cacheRead + cacheWrite`) with the current cache read. Require evidence of caching since the last context boundary, ignore misses of ≤1,024 tokens and show only misses of ≥20,000 tokens **or** ≥$0.10. The estimate uses the actual blended input/write price minus the actual read price (model list price on a total miss, zero if unavailable). Served model changes take precedence over the CLI's fixed five-minute idle label. This measures potentially re-billed overlap, not a byte-for-byte prefix comparison or an explanation from the provider.
- **Cache warming.** In Roam 1.12 the warmer bypasses generation hooks. `pi.providers` writes a standalone `pi.usage` commit after a replay, with no `cache_warm` tag, send timestamp or result status. We infer a refresh only from an isolated model-ledger increment for the preceding warm-enabled explicit-cache request, with cache activity and at most one output token. We reset the countdown and idle baseline at observation time (late by roughly the ping latency) and show each ping's own cost, plus the ping count and total since the last answer from the second ping on. A charge without these counters is skipped; an identical charge from another plugin or a charged, unsuccessful replay is indistinguishable. The notice reports observed spend, not a guarantee of a future hit.
- **Compaction costs.** Sum model-ledger deltas committed with the same `pi.compaction` task, including billed retries, and show a notice when it ends. This also covers nonblocking compactions whose summary is queued and placed later. No charge is inferred from a summary's length. Token counts include input, output, cache reads and writes. Dollar amounts use pi-ai's reported or estimated total. As in the CLI, miss and compaction costs below a cent are omitted.
- **Dropped reasoning.** Read actual assistant `diagnostics` from pi-ai: `anthropic_input_transformations` → `thinking_dropped`, `openai_input_transformations` → `reasoning`. Count matching transformations, list unique reasons and suppress an equal or smaller count on the next response of the same diagnostic kind. No guess from empty thinking blocks, cross-model conversion, or providers that report no diagnostics.

## Scope and recovery

One session-worker observer groups Durable commits by conversation, even with no page open. It distinguishes provider thing IDs (the agent's selection) from native provider IDs (assistant and usage records). A read-gated status object sends only expiry metadata and the latest notices; the page ticks locally. Times assume reasonably synchronized browser and worker clocks.

State is in memory. On first attachment after restart the worker seeds comparison and timing from the latest 50 entries and reads the selected model's current definition via `SessionModels`. A past retention change or two accounts with the same native provider/model can be ambiguous. A missing definition, history outside that window or a first request before attachment can leave a baseline unavailable. Old notices are not replayed. Warming timestamps and individual compaction costs cannot be recovered from cumulative `pi.usage` totals alone.

## Checks (from the repository root, Node 26)

```sh
npx biome check --error-on-warnings plugins/cache-ttl
npx tsc --noEmit -p .
node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 "plugins/cache-ttl/test/*.test.ts"
```
