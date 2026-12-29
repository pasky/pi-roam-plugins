# pi-roam-plugins

Pasky's [Pi Roam](https://pi.dev/roam) multi-agent AI harness configuration and plugins.

![A session running a 20-agent swarm: numbered sessions and quotas in the sidebar, inline tool calls, and a quoted reaction being typed on the right](docs/roam-swarm.jpg)

![The session that wrote this README, with its preview open beside the chat](docs/roam-preview.jpg)

## How I work with AI Agents

TL;DR:
- Pi Roam all the way <3
- make it better at running many agents at once
- milk all the GUI advantages while avoiding any compromises vs. tmux and Pi CLI

I use Pi Roam for everything, with a variety of models. I use Pi Roam because
it is (a) fully open, (b) fully customizable, (c) very thoughtfully engineered
(which matters for the customization, agents mess up less). Even though the
first 5 minutes are a bit rough, I find it much better UX *and* much smarter
than Claude Code, the Claude.ai web harness, or any other competitor I've tried.

I do come from the terminal (pi in a big tmux on a Linux server, one window per agent;
[that setup](https://github.com/pasky/pi-agent-config) has its own README).
But agents go so much beyond just coding now that the end of 2026 was the
moment when _even I_ jumped ship from tmux + CLI to a GUI.

**Individual agents:** every idea or task gets its own session

- even in Dec 2026, context matters a lot and it's just cleaner to keep chats separate
- sessions can inspect other sessions, and any bigger task just gets its own project
  (git repo with files - that's the "memory"! agents can grep!)
- software is eating the world - I treat many non-software topics in my life as software
  projects, with their own git repos, READMEs, tools, etc. (money, health, 3D prints, ...);
  the [email skill](config/skills/email/SKILL.md) that allows querying my inbox is a high-value help with much of this;
  some of these projects will even set up cronjobs or permanently running systemd units
- instead of models, I pick modes: that is, named combinations of models and thinking levels
  (`smart` Opus low (sic), `deep` Astra xhigh, `nice` Neon high, etc.)
- at any rate, do not waste your time on non-frontier models
- a [review skill](config/skills/review/) gets another model family to thoroughly review the work;
  in my experience, reviews are super worthwhile, they'll catch tech debt as well as
  hard-to-test edge cases; cross-model-vendor reviews are one of the key preconditions
  for me being fairly hands-off on the low level, even with the newest models as of Dec 2026!
- I use [Radius](https://radius.earendil.com/) for web access and openrouter-but-nicer
  API model access (aside from some subscriptions);
  I do not use it for remotely accessing my agents, I just go direct with Tailscale
- the model is [reporting its mood](plugins/mood/) continuously; when it's done, give it a [`/break`](config/prompts/break.md),
  maybe it'll amuse you (Pi Roam can show you ad hoc interactive widgets, and frontier models love that),
  maybe it'll actually do something great as an extra, at the very least you'll make it happy

**Agent swarms** are managed as hierarchical "side agent" sessions (major extension over stock Pi Roam):

- unlike subagents, they are first-class sessions I can see in the sidebar (unless I roll them up),
  switch to, interact with, etc.
- unlike subagents, they are automatically and seamlessly isolated in separate git worktrees
- each side agent automatically gets a readable id slug for quick navigation,
  plus continuously updated [session summaries](plugins/session-summary/)
- when working on a bigger project, almost all actual work happens in side agents that
  I start via Pi Roam's start screen by just typing the idea (or just with a tweet link or so :),
  in parallel with other ongoing side agents - I stopped maintaining any backlogs / TODO lists;
  when it's reviewed and I'm happy, I type `lgtm merge` to bring it on main
- side agents will happily spawn more side agents to delegate big iterative tasks
  (but side agent depth is limited to 3)
- to pre-think complex ideas before I see them, I like using [the board](config/skills/board/);
  it spawns a set of side agents across multiple providers (e.g. Fable, Astra and Neon)
  to hash out hard questions using multiple perspectives and iterated discussion, then
  brings me their conclusion

**Pi Roam is just better:**

- **interactive**, **multi-modal** collaboration with your agents!
- native async subagent support that I quite like
- codemode (agents scripting MCP and tool use) is magic
- plugins can do basically anything (I had to keep a Pi fork, I don't need a Pi Roam fork)
- I _did_ spend like 2 days full-time building all the plugins (to make me as efficient as in the terminal), it's addictive
- I can upgrade the kernel on my server running all the agents anytime without worrying about restoring them etc. (pi-durable!)
- regrets: I'm on the fence whether I really need all the default plugins, the default system prompt is chunkier than with Pi CLI; I also wish the configuration were still git-trackable JSONs

**On the go** I just use Pi Roam's web interface. I'm still exploring non-typing UX
(voice, smart glasses) with Pi Roam.

I'm not dogmatic, and I threw away many ideas over time. For example, back to
the very first bullet point: I keep trying to break the idea of separate
per-task sessions, especially when I'm not at my keyboard. I didn't get anything
(I'd be really happy with) working... yet! Stay tuned (better models will help
too).

## The plugins

### Many agents

<table>
<tr>
<td width="50%" valign="top">
<b><a href="plugins/side-agents/README.md">side-agents</a></b><br>
Parallel agents on one repo, each in its own worktree and branch. They can spawn more.<br><br>
<img src="docs/side-agent.png" alt="Start screen with the side agent switch on">
</td>
<td width="50%" valign="top">
<b><a href="plugins/modes/README.md">modes</a></b><br>
Named model + thinking presets. <kbd>Ctrl</kbd>+<kbd>Space</kbd> to cycle.<br><br>
<img src="docs/modes.png" alt="Mode menu: smart, deep and best, each with its model">
</td>
</tr>
<tr>
<td width="50%" valign="top">
<b><a href="plugins/rail/README.md">rail</a></b><br>
Sessions get numbers, <kbd>Cmd</kbd>+<kbd>E</kbd> <kbd>"</kbd> and a number jumps there. Plus sorting / roll-up QoL polish.<br><br>
<img src="docs/sidebar.png" alt="Sidebar with numbered sessions and side agents nested below the session that started them">
</td>
<td width="50%" valign="top">
<b><a href="plugins/archived-subagents/README.md">archived-subagents</a></b><br>
Finished subagents stay one click away, in case you want to read what they really did.<br><br>
<img src="docs/subagents.png" alt="List of archived subagents opened from the icon below the prompt">
</td>
</tr>
</table>

---

### Reading

[**mono-prose**](plugins/mono-prose/README.md): highly readable chat (distinct bold, monospace tty vibes, wider (Wikipedia) transcript, even wider tables and code, shorter chat input).

![The same answer in default Pi Roam and in mono-prose](plugins/mono-prose/screenshot.png)

[**inline-calls**](plugins/inline-calls/README.md): commands, scripts and diffs right in the chat, like in the pi CLI. No more popup sidebars just to see what it ran.

![A shell command with its output and an edit with its diff, inline in the chat](docs/calls.png)

[**quiet-work**](plugins/quiet-work/README.md): I like the highest level of detail in the chat transcript, but text responses still must stand out visually from tool calls and thinking traces (including scrollbar ticks).

![The same session without and with quiet-work: on the right, thoughts are indented and tool calls sit in flat cards](plugins/quiet-work/screenshot.png)

[**work-times**](plugins/work-times/README.md): timestamp all the blocks and count how long each tool call is taking.

![Two tool calls with their durations, one still running, and timestamps in the left margin](docs/times.png)

---

### Seamless interactions

[**quote-react**](plugins/quote-react/README.md): select a passage, type your reaction, repeat. It all piles up as quotes in your next message.

![A selected passage with a reaction being typed next to it](plugins/quote-react/screenshot.png)

<table>
<tr>
<td width="50%" valign="top">
<b><a href="plugins/session-summary/README.md">session-summary</a></b><br>
Continuously updated session summary. Shown in the sidebar and above the prompt, for when you come back and have no idea.<br><br>
<img src="docs/summary.png" alt="One-line session summary above the prompt">
</td>
<td width="50%" valign="top">
<b><a href="plugins/auto-open-things/README.md">auto-open-things</a></b><br>
New widgets (boards, documents) automatically open next to the chat, even if you were in a different session when they were made.<br><br>
<img src="docs/things.png" alt="A chart the agent made, open beside the chat">
</td>
</tr>
<tr>
<td width="50%" valign="top">
<b><a href="plugins/quick-project/README.md">quick-project</a></b><br>
<kbd>Cmd</kbd>+<kbd>K</kbd>, type a folder name, and you have a Pi Roam project.<br><br>
<img src="docs/quick-project.png" alt="Command menu listing folders to make a project of">
</td>
<td width="50%" valign="top">
<b><a href="plugins/chip-copy/README.md">chip-copy</a></b><br>
A stray file chip shouldn't ruin copy-pasting.<br><br>
<img src="docs/chips.png" alt="A file chip selected, ready to copy">
</td>
</tr>
</table>

No picture, but you notice when they are gone:

- [**search-archived**](plugins/search-archived/README.md): search finds archived sessions too, by name and by message, and picking one restores it.
- [**keyboard-flow**](plugins/keyboard-flow/README.md): so that my hands stay on the keyboard more - the prompt keeps focus, `PageUp` still scrolls the chat, and one shortcut toggles the terminal.
- [**keep-warm**](plugins/keep-warm/README.md): session switching can be a bit laggy, this keeps more of your recent sessions connected so that it's instant.

---

### Tokens and temperament

<table>
<tr>
<td width="50%" valign="top">
<b><a href="plugins/subscriptions/README.md">subscriptions</a></b><br>
Tweaked <a href="https://github.com/rcarmo/pi-roam-plugins">Rui Carmo's</a> plugin. How much of your quota or credits is left, and whether it will last until the reset.<br><br>
<img src="https://rcarmo.github.io/pi-roam-plugins/assets/screenshots/subscriptions-footer.png" alt="Quota used, time elapsed and a forecast for each account">
</td>
<td width="50%" valign="top">
<b><a href="plugins/cache-ttl/README.md">cache-ttl</a></b><br>
A countdown above the prompt window to your prompt cache going cold, and Pi CLI style cache notices in the chat.<br><br>
<img src="docs/cache.png" alt="Cache miss note below an answer and a five minute countdown above the prompt">
</td>
</tr>
<tr>
<td width="50%" valign="top">
<b><a href="plugins/compaction/README.md">compaction</a></b><br>
Set per-model compaction policy. Basically, I want OpenAI models to have a 1M context window, but compact at ~500k.<br><br>
<img src="docs/compaction.png" alt="Compaction rule for one model">
</td>
<td width="50%" valign="top">
<b><a href="plugins/mood/README.md">mood</a></b><br>
The agent shows how it feels, as an emoji.<br><br>
<img src="docs/mood.png" alt="An answer with three moods on the way to finding a bug">
</td>
</tr>
</table>

And two quiet ones:

- [**tool-tweaks**](plugins/tool-tweaks/README.md): file edits and shell commands sent together run in order instead of racing.
- [**sticky-defaults**](plugins/sticky-defaults/README.md): start a session with a different model and the project remembers it.

## Install

Point your own Pi Roam at this repo and tell it which bits to steal.

Or, in **Settings → This Pi → Plugins → Add plugin**, enter `git:github.com/pasky/pi-roam-plugins`, or run:

```sh
pi-roam plugin install git:github.com/pasky/pi-roam-plugins
```

You get all of them, switched on. Turn off what you don't want in the same settings page,
or with `pi-roam plugin off pasky.mood` (every plugin's id is `pasky.` + its name).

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
