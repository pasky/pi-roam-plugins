# Quick new project

Adds a **Quick new project…** command to the command menu (`Cmd+K` / `Ctrl+K`) so you can create a project in one step by typing or picking a folder path.

## What it does

- Press **Cmd+K** (or **Ctrl+K**) anywhere and pick **Quick new project…**.
- Type or paste a path (e.g. `~/projects/my-app`, `/home/you/my-app`, or `projects/my-app`), or type folder words to search below your home directory.
- Press **Tab** on a folder to drill into its subfolders, or **Backspace** in an empty field to switch machines.
- Press **Enter** to create the project:
  - **Name**: automatically derived from the folder's basename (e.g. `my-app`).
  - **Settings**: uses **This device** (or the chosen machine), your nearest **Session defaults** (model, thinking, etc.), and non-private visibility.
  - **Missing folders**: if the path doesn't exist yet, **Create folder & project “…”** creates the folder first and then the project.
  - Opens the newly created project right away.

## Keyboard shortcut

You can bind a direct shortcut to `pasky.quick-project.quick-new-project` in **Settings → Your preferences → Keyboard shortcuts** (or `keybindings.json`).
