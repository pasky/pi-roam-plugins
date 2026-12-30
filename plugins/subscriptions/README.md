# Subscriptions

The Coding sidebar and **Subscriptions** session pane show Pi owners the allowances, reset times and prepaid balances reported by their providers.

`pasky.subscriptions` is a self-contained fork of [Rui Carmo’s Subscriptions plugin](https://github.com/rcarmo/pi-roam-plugins/tree/350c517a30e46ae2b5d32e2ea994e17448d4b925/plugins/subscriptions) and its shared helpers, vendored from `rcarmo/pi-roam-plugins` at commit `350c517a30e46ae2b5d32e2ea994e17448d4b925` (v0.1.14). Copyright © 2026 Rui Carmo, [MIT license](LICENSE). The usage adapters also carry the [Kintsugi MIT notice](KINTSUGI-LICENSE.txt) for Lucas Meijer and Rui Carmo.

[![Light-mode Subscriptions pane. Kiteforge AI has used 64% of its five-hour allowance and 27% of its weekly allowance. Mint Lantern has $48.60 in available credit.](https://rcarmo.github.io/pi-roam-plugins/assets/screenshots/subscriptions-pane.png)](https://rcarmo.github.io/pi-roam-plugins/assets/screenshots/subscriptions-pane.png)

## Check whether an allowance will last

Choose **+ → Subscriptions** in a session or run **Open subscriptions pane** from `Cmd+K` / `Ctrl+K`. Compare the percentage of the allowance used with the percentage of time elapsed in each window. The coloured gap shows how far ahead of or behind a steady pace you are.

In this example, Kiteforge AI is **ahead of pace** in its five-hour window (64% used, about 40% elapsed) and **behind pace** for the week (27% used, 50% elapsed). Both screenshots use fictional providers, original logos and sample data.

**Forecast** estimates when you will reach the limit at the average rate since the window began. **Not before reset** means the allowance should last at that rate. Prepaid accounts show available credit and, where the provider reports it, spending this month. For local token counts and cost estimates, use **Usage**.

In the session pane, **Send to Agent** previews the active provider’s quota percentages. It does not include other accounts, account names, credit balances or billing details.

## Check the active account in the sidebar

Open the ring beside **Inbox** to see how much of the current allowance remains. The ring stays visible when you collapse the sidebar or hide its account list. Its popover names the allowance shown. It normally shows the primary window, switching if another window has reached its limit or is forecast to run out sooner. After a scheduled reset, the last reading remains until the provider confirms the new one.

[![Dark-mode sidebar with the footer gauge expanded beside Inbox. The popover shows 36% of Kiteforge AI’s current allowance left and $48.60 in Mint Lantern credit.](https://rcarmo.github.io/pi-roam-plugins/assets/screenshots/subscriptions-footer.png)](https://rcarmo.github.io/pi-roam-plugins/assets/screenshots/subscriptions-footer.png)

The sidebar puts the active account first and expands its meter; fold it, and the next active account stays folded too, also after a reload. Each small ring shows the time until that allowance resets. It follows the selected model in the conversation, focused subagent tab or New Session composer. If the active provider has no meter, the ring shows no quota. Open it to see other accounts.

Choose **Show in sidebar** or **Hide in sidebar** in the footer, or change **Show subscriptions in the sidebar** in **Your preferences → Subscriptions**. Both the list and the ring disappear when there are no supported accounts.

## Supported accounts

Pi Roam finds configured model providers (`ModelProvider` things) in Global and other workspaces. It uses their `ProviderMark` icons to identify accounts.

- GitHub Copilot and OpenCode Go report subscription limits. Anthropic and xAI require a subscription OAuth sign-in.
- Mistral reports the monthly API allowance, separate from Vibe and prepaid credits. Its billing endpoint is in beta and may refuse your API key. Subscriptions skips accounts that require a model-specific key.
- Radius, OpenRouter, DeepSeek, Moonshot AI and Moonshot AI CN report balances. Radius billing requests go only to the HTTPS origin configured by Pi Roam (`https://radius.pi.dev` by default, or `PI_ROAM_RADIUS_GATEWAY` on the server). The sign-in must match that origin. After switching gateways, sign in again.
- For **OpenAI** with **Sign in with ChatGPT**, select [ChatGPT usage](https://chatgpt.com/settings/usage). This opens the account signed in to ChatGPT in your browser, which may differ from the one in Pi Roam. This sign-in does not grant access to the Codex usage endpoint.
- **OpenAI Codex** shows its own usage windows in Pi Roam. Subscriptions skips OpenAI and OpenAI Codex accounts that use API keys, including keys that override stored sign-ins.

## Refresh readings and check access

The server queries providers and caches the results. Choose **Refresh subscriptions** to request an update. If a check fails temporarily, **Stale** marks the last successful reading. An explicit refusal to read usage clears the old numbers and shows **Unavailable**.

API keys and OAuth tokens stay on the server. In Code Mode, `pasky__subscriptions__status` returns details only for providers the session has permission to **Use**. Agents can open or close the session pane with `pasky__subscriptions__pane__open` and `pasky__subscriptions__pane__close`.

```mermaid
---
config:
  flowchart:
    curve: step
    rankSpacing: 34
    nodeSpacing: 28
---
flowchart LR
  APIs["`**Provider APIs**
Usage and credits`"]
  Service["`**Pi Roam server**
Poll and cache usage`"]
  APIs <--> Service
  subgraph Client["Browser"]
    Tracker["`**Active model**
Select provider`"]
    Footer["`**Footer gauge**
Allowance or credit`"]
    Rail["`**Sidebar**
Account meters`"]
    Pane["`**Session pane**
Usage details`"]
    Tracker --> Footer & Rail & Pane
  end
  Service -->|"Owner only"| Tracker
```

## Installation

```sh
pi-roam plugin install git:github.com/pasky/pi-roam-plugins --yes
pi-roam plugin on pasky.subscriptions
```

## Tests

From the repository root with Node 26 and Chromium installed, run the unit, integration and browser tests together:

```sh
node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 plugins/subscriptions/test/*.test.ts plugins/subscriptions/test/*.test.tsx
```
