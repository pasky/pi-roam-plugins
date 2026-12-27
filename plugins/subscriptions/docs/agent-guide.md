# Check provider quotas and reset times

When someone asks how much allowance remains or when it resets, check the provider’s own reading. Use Usage instead for tokens and estimated costs recorded by Pi.

## Find the right account

Inspect `api("pasky__subscriptions")` in Code Mode. Call `pasky__subscriptions__status({})`. The agent sees supported accounts the session can Use. An empty list does not mean every account is exhausted.

Match the provider and account before quoting a number. For an update, call `pasky__subscriptions__status({ providerId, refresh: true })` with the returned `providerId`. Respect provider cooldowns. Check `stale`, `error` and `usage.checkedAt` where available. Label an old reading with its time. Missing usage is unknown. An explicit usage-access refusal removes cached figures; do not quote an earlier reading as current.

## Interpret the reading

Distinguish `windows[].usedPercent` from `allowances[].remainingPercent`. Give each window’s duration and `resetsAt` when available. Label estimated percentages and forecasts. Share account names or balances only with permission.

For `openai`, `usage` is null. Direct the person to [ChatGPT usage](https://chatgpt.com/settings/usage) and remind them to check the browser account. Only `openai-codex` reports Codex limits here.

For `mistral`, the `API month` window is the monthly API allowance, not a balance or Vibe usage. The beta endpoint can refuse an inference key.

`pasky__subscriptions__pane__open({})` shows the owner’s meters. **Send to Agent** previews only the active provider’s quota percentages. The plugin cannot buy credit or change plans.
