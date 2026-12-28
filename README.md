# pi-roam-plugins

Pasky's plugins for [Pi Roam](https://pi.dev), the web home of the
[pi](https://github.com/earendil-works/pi) coding agent.

They make it denser, more keyboard-driven, and better at running many agents at once.
Take all of them, or just the ones you like.

![Pi Roam with the plugins: numbered sessions and nested side agents in the sidebar, a monospace answer, a mode and a mood by the prompt](docs/session.png)

## How I use Pi Roam

I come from the terminal: pi in a big tmux on a Linux server, one window per agent
([that setup](https://github.com/pasky/pi-agent-config) has its own README).
Most of this repo is me porting the habits I missed, then fixing whatever annoyed me that day.

- **Every idea gets its own agent.** I hit `Cmd+S` on the start screen, type the idea (or just
  paste a tweet link) and send it off to its own git worktree, next to all the others already running.
  I don't keep a TODO list anymore. When I like the result, I say `lgtm merge`.
- **Models are modes.** `smart` is Opus and `deep` is Astra, both for real work; `research` is Luna, for
  burning lots of tokens on digging. `Ctrl+Space` switches. When a new model comes out, I change the mode, not my habits.
- **Claude reviews GPT, GPT reviews Claude.** The [review skill](config/skills/review/SKILL.md)
  always picks the other lab. This is a big part of why I can be so hands-off.
- **Hard questions go to [the board](config/skills/board/SKILL.md).** Fable, Astra and Neon each work
  the problem alone, then argue about it, and I get a memo.
- **Not just code.** Money, health, 3D prints: each is a project with a git repo and an agent.
  The [email skill](config/skills/email/SKILL.md) helps a lot there.
- **Agents report their mood.** When one has had a long day, I send it on a
  [`/break`](config/prompts/break.md). Sometimes it even makes something great.

And no, I didn't write the plugins by hand. I tell pi what bugs me and it fixes its own UI.

## The plugins

### Many agents

<img src="docs/sidebar.png" align="right" width="300" alt="Sidebar: numbered sessions, side agents nested below the session that started them, each with its worktree number and status">

- [**side-agents**](plugins/side-agents/README.md): parallel agents on one repo, each in its own worktree and branch. They can spawn more.
- [**modes**](plugins/modes/README.md): named model + thinking presets. `Ctrl+Space` to cycle, `@deep` to mention one.
- [**session-summary**](plugins/session-summary/README.md): sessions name themselves after what's going on in them, and keep the name current.
- [**rail**](plugins/rail/README.md): numbered sessions in the sidebar. `Cmd+E "` and a number jumps there, tmux style.
- [**archived-subagents**](plugins/archived-subagents/README.md): finished subagents stay one click away.

<br clear="right">

![The start screen with the mode menu open and the side agent switch on](docs/start.png)

### Reading

- [**inline-calls**](plugins/inline-calls/README.md): commands, scripts and diffs right in the chat, like in the pi CLI. No more clicking to see what it ran.
- [**quiet-work**](plugins/quiet-work/README.md): tool calls and thoughts step back, answers stand out. Scrollbar ticks take you to each one.
- [**mono-prose**](plugins/mono-prose/README.md): answers in monospace, with glowing mint bold. Also wider tables and code.

![The same session without and with quiet-work: on the right, thoughts are indented and tool calls sit in flat cards](plugins/quiet-work/screenshot.png)

![The same answer in default Pi Roam and in mono-prose](plugins/mono-prose/screenshot.png)

### Typing and getting around

- [**quote-react**](plugins/quote-react/README.md): select a passage, type your reaction, repeat. It all piles up as quotes in your next message.
- [**keyboard-flow**](plugins/keyboard-flow/README.md): the prompt keeps focus, `PageUp` scrolls the chat anyway, and one shortcut toggles the terminal.
- [**quick-project**](plugins/quick-project/README.md): `Cmd+K`, type a folder, and you have a project.
- [**keep-warm**](plugins/keep-warm/README.md): your last 10 sessions stay connected, so switching back is instant.
- [**auto-open-things**](plugins/auto-open-things/README.md): new widgets, boards and documents open beside the chat, even if you were elsewhere when they were made.
- [**chip-copy**](plugins/chip-copy/README.md): right-click a file chip to copy its full path.

![Quote react: a selected passage with a reaction being typed next to it](plugins/quote-react/screenshot.png)

### Tokens and money

<img src="https://rcarmo.github.io/pi-roam-plugins/assets/screenshots/subscriptions-footer.png" align="right" width="300" alt="Subscriptions: quota used, time elapsed and a forecast for each account">

- [**subscriptions**](plugins/subscriptions/README.md): how much of your Codex or Claude quota is left, and whether it will last until the reset. Fork of [Rui Carmo's](https://github.com/rcarmo/pi-roam-plugins).
- [**cache-ttl**](plugins/cache-ttl/README.md): a countdown to your prompt cache going cold, and a note in the chat when a miss cost you money.
- [**compaction**](plugins/compaction/README.md): set per model when to compact. A 1M context window doesn't mean you want to fill it.

<br clear="right">

### Agent behavior

- [**mood**](plugins/mood/README.md): the agent shows how it feels, as an emoji. 🙂
- [**tool-tweaks**](plugins/tool-tweaks/README.md): file edits and shell commands sent together run in order instead of racing.
- [**sticky-defaults**](plugins/sticky-defaults/README.md): start a session with a different model and the project remembers it.

## Install

In **Settings → This Pi → Plugins → Add plugin**, enter `git:github.com/pasky/pi-roam-plugins`, or run:

```sh
pi-roam plugin install git:github.com/pasky/pi-roam-plugins
```

You get all of them, switched on. Turn off what you don't want in the same settings page,
or with `pi-roam plugin off pasky.mood` (every plugin's id is `pasky.` + its name).

Or point your own pi at this repo and tell it which bits to steal.

## My config

[`config/`](config/) is my actual `~/.config/pi`: global [`AGENTS.md`](config/AGENTS.md), skills, prompts and
keybindings. Installing the plugins doesn't touch yours; it's here to read and borrow from.

<details>
<summary>Using it as your whole config (mostly a note to self)</summary>

Move any existing `~/.config/pi` away, then:

```sh
ln -s ~/projects/pi-roam-plugins/config ~/.config/pi
```

Edits are live as saved, and so is switching branches in this checkout.

Files that belong to a plugin live in its folder, with a relative symlink in `config/`:

- `config/server/default/keybindings.json` → `plugins/keyboard-flow/keybindings.json`
- `config/skills/agent-setup` → `plugins/side-agents/skills/agent-setup`

`models.json` is gitignored, since it may hold API keys and this repository is public; keep tokens out of `mcp.json` too.

</details>

## Hacking

```sh
git clone https://github.com/pasky/pi-roam-plugins ~/projects/pi-roam-plugins
cd ~/projects/pi-roam-plugins
npm install --ignore-scripts
pi-roam plugin install .
```

Each folder in `plugins/` with a `plugin.json` is a plugin. After a change, click **Apply** or run `pi-roam apply`.

`npm run format`, `npm run check` and `npm test` do what you'd expect; the last two need Node 26.
`npm run screenshots` retakes the ones in `docs/`, with made-up sessions.

## License

[MIT](LICENSE)
