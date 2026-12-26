# Auto-open things

Automatically opens new **HTML widgets** (`pi.html-widgets.widget`), **canvas boards** (`pi.canvas.board`), and **markdown documents** (`pi.markdown-documents.document`) beside the chat on desktop viewports when you view or switch back to a session.

## Why

Pi Roam's built-in `pi__things__workspace__open` broadcasts an ephemeral `ShownThings` event only to browsers currently viewing that session. If you start a task in one session and switch to another while the agent works, the event fires with no listeners and the new widget sits unopened behind the **`[+]`** button when you return.

## How it works

- Mounts a headless watcher inside every session view's side area via `SessionParts` (`opens: "open"`, so nothing is added to the **`[+]`** menu).
- Watches the session's own things (`useManagedThings(session, { from: "here" })`).
- On desktop viewports (`!useNarrowViewport()`), opens any eligible thing not yet recorded in a per-session stored `pageSlot` using `side.open(thing, { focus: false })`.
- Remembers opened thing IDs in browser storage so manually closing a tab keeps it closed.
