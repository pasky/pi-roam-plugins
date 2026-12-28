- Apply your plugin changes live once tested.
- `npm test` and `npm run check` need Node 26; the shell's default is 22, where worker tests fail with `getTestContext is not a function`. Use Pi Roam's own: `PATH=$(ls -d ~/.local/share/pi/install/node/node-v26*/bin):$PATH npm test`.

## Screenshots

`npm run screenshots` (Node 26, as above) retakes `docs/*.png`; `SHOTS=mood,cache npm run screenshots` only those scenes. Never screenshot the live Pi (private sessions) or mock the UI in HTML: `scripts/screenshots.ts` runs the real app on a throwaway test server (`openPage`) in headless Chromium.

To add one, copy a `shot(...)` scene there, and list its plugin in `PLUGINS`:

- **What the agent says and does:** `scripted([...])` gives the model's answers in turn. `callAnswer("bash" | "edit" | "codemode", args)` makes a real tool call, so subagents, widgets and diffs are real. An answer starting with `COLD` misses the prompt cache. A subagent runs the same script from its start: spawn it with `tools: []`, or it repeats the call.
- **State no agent makes** (side agents, summaries, a row's working/failed mark): write it through the plugin's own server store or remote, as `sideAgent` and `summarize` do.
- **Size:** for a README card use the `NARROW` window and crop with `chat(y, height)`; a crop of about 600 px stays readable at half width. A full 1200 px window does not. `shoot` saves at 2x.
- **Waiting:** wait for the element or `answered("text")`, then `shoot`, which lets animations settle. Move the mouse off rows, or their hover shows.
- **Look at every picture** before committing (`montage docs/*.png` puts them on one sheet): a scene can pass and still be cropped wrong.
- `scripts/demo-provider/` is generated: Pi Roam's test provider with real model names. It has to load through `shipped` (its name is `pi.*`), and from a folder without a leading dot, or it is silently not found ("no kind pi.test-model-provider.faux"). If a Pi Roam update breaks a replacement in `scripts/demo-provider.ts`, it says which.

To preview the README as GitHub shows it: render it with `gh api /markdown`, inline the images (webp, a widget's limit is 2 MiB) and show it as an HTML widget. Port forwards need Remote access, which is off.
