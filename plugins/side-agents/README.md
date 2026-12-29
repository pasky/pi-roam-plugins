# Side agents

Port of [`pi-side-agents`](https://github.com/pasky/pi-side-agents) to Pi Roam: run parallel coding sessions on the same project without stepping on each other's toes — each side agent gets its own Pi Roam session, pooled git worktree (`../<repo>-agent-worktree-####`), topic branch (`side-agent/<slug>`), and project lifecycle scripts, with zero `tmux` plumbing.

## What it does

- **Start-screen toggle (`Cmd+S` / `Ctrl+S`):** adds a **Side agent** toggle pill to the *"What do you want to do?"* composer footer (leaving `StartComposer` and `pasky.modes` untouched), remembered per project. When active, submitting your prompt allocates a clean worktree slot on a branch named by the summary model (`pasky.session-summary`; without its answer in 5 s, after the prompt's first three meaningful words), moves the new session there and runs `.pi/side-agent-start.sh`. The first turn waits for all of it, however long it takes; if it fails, the agent's tools are blocked with the error and the next message tries again.
- **Worktree pool & reuse:** scans sibling `../<repo>-agent-worktree-####` slots, skips locked (`.pi/active.lock` or `git worktree lock`)/dirty/parent-protected slots, detaches + resets + cleans + checks out `side-agent/<slug>`, safely prunes merged old `side-agent/*` branches, symlinks `.pi/side-agent-*` from the main repo, and writes `.pi/active.lock` (including `parentRepo`, `parentBranch`, `agentId` so `.pi/side-agent-finish.sh` needs no persistent shell env vars). Works over `pi.environments` (`MachineHost.env`), so it works on SSH and Radius machines too.
- **Archive / Restore lifecycle:**
  - **Archiving** a side-agent session automatically releases `<worktree>/.pi/active.lock` so the slot returns to the pool (while leaving unmerged branches parked in git).
  - **Restoring** one gives it its worktree back before its next turn: the same one if it still holds the branch, else another from the pool (never a checkout outside it), where the start script runs again. Nothing follows archived side agents meanwhile.
  - **Deleting** a session cleans up its lock and database record via `SessionRemoved`.
- **Agent orchestration tools (`pasky__side_agents__tools`):** switchable under **Settings → Agent tools → Side agents**:
  - `start({ description, branchHint, model?, mode? })` — spawns a child session (up to depth 3) in the same project, resolves `mode` against `pasky.modes.modes`, opens its `a2a` inbox, sends `description`, and automatically delivers the child's final answer, error, or stop back to the parent when the run finishes.
  - `send({ target, message, steer? })` — sends a steering or follow-up message to a direct child (by `agentId` or `session` ID) or `"parent"`.
  - `status({ target, entries? })` — inspects a direct child or `"parent"` with live state and a bounded tail of the newest transcript entries (default 3) plus any active tool/retry.
  - `stop({ target })` — aborts the running turn of a direct child.
  - `list({})` — returns `{ self, parent, children, all }` with live run states (`idle`, `busy`, `failed`, `stopped`, `archived`).
  - `archive({ sessions })` — archives finished direct children (not busy ones, nor other sessions'), releasing their worktree slots back to the reuse pool; returns `{ archived, refused }`.
- **Prompt-cache-safe `<side_agent>` context:** injected only into side-agent sessions with immutable birth facts (branch, worktree, finish workflow, and parent session ID for automatic reporting / `send({ target: "parent" })`).
- **Visual sidebar nesting:** child sessions spawned by an agent nest visually under their parent session in the sidebar using CSS flex `order` and Pi Roam's native `--rail-depth` indentation (no DOM reparenting, full compatibility with Pinned/Archive/Things/`pasky.subscriptions`).
- **Sidebar badges & subtree folding:** a side agent's row starts with its worktree number and agent id (`⎇2 rewrite-parser`), its summary dimmed after them; a long id is trimmed, and hovering the row shows it whole. Where side agents are nested below a session, its number (a chevron on a session with no worktree) folds them, like a project's folder icon; the hidden sessions' combined state (working, else failed, else unread, else latest activity) then shows beside it. Folds are kept per person on each device, and opening a hidden session unfolds its parents. Pi Roam has no extension point inside session rows, so the badge is placed there by the rail's `data-coding-*` attributes and may need an update when those change.
- **Management & orphan lock cleanup (`Cmd+K → Side agents…`):** inspect active side agents, jump to sessions, scan worktree slots, and reclaim stale `.pi/active.lock` files.
- **Dirty worktree warning:** when an allocation passes over a free worktree because of uncommitted files, a ⚠ beside the project's name says which; it opens the sheet above, and a scan or the next allocation updates it.

## Setup skill

Symlink `skills/agent-setup` (as this repository's `config/` does) into `~/.config/pi/skills/agent-setup` and mention `@agent-setup` in any project session to scaffold `.pi/side-agent-start.sh` and `.pi/side-agent-finish.sh`.
