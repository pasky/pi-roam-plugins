# Archived subagents

Tiny web plugin (`pasky.archived-subagents`) that keeps archived subagents reachable once all subagents in a session are archived (when Pi Roam's built-in `SubagentsBar` hides).

## What it does

- **Quiet composer footer icon:** renders a compact robot icon + count on the right side of the main composer footer (beside session cost/context) **only** when `subagents.rows.length === 0 && archivedSubagents.rows.length > 0`. Clicking it opens a popover listing all archived subagents (newest first) with click-to-open and **Restore**.
- **`Cmd+K` → Open subagent…:** replaces `ConversationCommands` so the command stays enabled when all subagents are archived and includes archived subagents (tagged `Archived`) alongside active ones.
- Leaves Pi Roam's built-in `SubagentsBar` completely untouched whenever unarchived subagents exist.
