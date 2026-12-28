---
name: agent-setup
description: Initialize or update setup for pasky.side-agents in Pi Roam (worktree bootstrap and merge/PR finish scripts)
---

# Side Agent Setup (Pi Roam)

Set up the `pasky.side-agents` lifecycle scripts for this project.

Initial first-time setup (no `.pi/side-agent-*` yet): work through two phases — interview, then file creation.
Finish by backing up this `SKILL.md` to `.pi/side-agents/agent-start~/SKILL.md` for easy future upgrades.

Update setup: chat with the user about what needs changing, using the file templates below as reference.

Upgrade setup: diff this file against `.pi/side-agents/agent-start~/SKILL.md` and discuss changes with the user, then update the backup.

**Important (local-only files):** everything this skill creates is under `.pi/` and is local/runtime configuration. Do **not** `git add`, `git add -f`, or commit these files. They should remain untracked. If they were accidentally committed, remove them from git tracking while keeping them locally.

## Phase 1: Interview

Ask the user the following questions (autonomously propose project-specific defaults for 1, 2, and 4 first):

1. **Main branch name** – What is the primary integration branch? *(default: `main`)*
2. **Bootstrap steps** – Does each agent worktree need custom setup before work begins (e.g. `npm ci`, `uv sync`, copying `.env` files)?
3. **Finish policy** – When a side agent finishes, should it:
   - **Rebase locally, then fast-forward** into the integration branch in the parent checkout *(default)*, or
   - **Push and open a GitHub pull request** (`gh pr create`) instead?
4. **Overwrite existing files** – If `.pi/side-agent-start.sh` or `.pi/side-agent-finish.sh` already exist, overwrite them? *(default: no)*

Collect all answers before proceeding to Phase 2.

---

## Phase 2: Create Setup Files

Determine the git repository root:

```bash
GIT_ROOT=$(git rev-parse --show-toplevel)
```

Create the two scripts below (make both executable with `chmod +x`). Unlike Pi CLI's `pi-side-agents`, Pi Roam's `pasky.side-agents` plugin injects the finish workflow directly into side-agent sessions' `<side_agent>` system prompt, so no separate `.pi/side-agent-skills/finish/SKILL.md` is required.

---

### File 1: `$GIT_ROOT/.pi/side-agent-start.sh`

Substitute `MAIN_BRANCH_VALUE` with the chosen main branch name, then append any project bootstrap commands. Keep the `${PI_SIDE_PARENT_BRANCH:-...}` fallback verbatim so nested side agents integrate into their parent agent's branch.

```bash
#!/usr/bin/env bash
set -euo pipefail

PARENT_ROOT="${1:-}"
WORKTREE="${2:-$(pwd)}"
AGENT_ID="${3:-unknown}"
# Nested side agents integrate into their parent agent's branch, not main.
MAIN_BRANCH="${PI_SIDE_PARENT_BRANCH:-MAIN_BRANCH_VALUE}"

BRANCH="$(git -C "$WORKTREE" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
if [[ "$BRANCH" == "HEAD" ]]; then
  BRANCH=""
fi
if [[ -z "$BRANCH" ]]; then
  echo "[side-agent-start] Could not determine current branch in $WORKTREE."
  exit 1
fi

echo "[side-agent-start] agent=$AGENT_ID branch=$BRANCH target=$MAIN_BRANCH"

if [[ "$BRANCH" == "$MAIN_BRANCH" ]]; then
  echo "[side-agent-start] ERROR: child worktree is on $MAIN_BRANCH; expected a dedicated agent branch."
  exit 1
fi

# The worktree is already checked out to the parent's HEAD by pasky.side-agents.
echo "[side-agent-start] Worktree ready at $(git -C "$WORKTREE" rev-parse --short HEAD)."
```

- If **no custom bootstrap**, append:
  ```bash
  if [[ -x "$WORKTREE/.pi/side-agent-bootstrap.sh" ]]; then
    "$WORKTREE/.pi/side-agent-bootstrap.sh"
  fi
  ```
- If **specific bootstrap commands**, append them directly (e.g. `cd "$WORKTREE"` then `npm install`, `cp .env.example .env`, etc.).

---

### File 2: `$GIT_ROOT/.pi/side-agent-finish.sh`

Notice the `.pi/active.lock` fallback at the top: Pi Roam's `bash` tool runs fresh shells with no persistent session env vars, so `pasky.side-agents` records `parentRepo`, `parentBranch`, and `agentId` in `.pi/active.lock`. The script works both when run directly (`.pi/side-agent-finish.sh`) and when invoked with explicit `PI_SIDE_*` env vars.

#### Option A: Local rebase + fast-forward policy (default)

Substitute `MAIN_BRANCH_VALUE` with the chosen main branch name:

```bash
#!/usr/bin/env bash
set -euo pipefail

# Read defaults from .pi/active.lock when PI_SIDE_* env vars are not set.
read_lock_field() {
  local field="$1"
  [[ -f ".pi/active.lock" ]] || return 0
  node -e '
    const fs = require("fs");
    try {
      const data = JSON.parse(fs.readFileSync(".pi/active.lock", "utf8"));
      const v = data[process.argv[1]];
      if (typeof v === "string") process.stdout.write(v);
    } catch {}
  ' "$field" 2>/dev/null || true
}

LOCK_PARENT_REPO="$(read_lock_field parentRepo)"
LOCK_PARENT_BRANCH="$(read_lock_field parentBranch)"
LOCK_AGENT_ID="$(read_lock_field agentId)"

PARENT_ROOT="${PI_SIDE_PARENT_REPO:-${1:-$LOCK_PARENT_REPO}}"
AGENT_ID="${PI_SIDE_AGENT_ID:-${2:-${LOCK_AGENT_ID:-unknown}}}"
EFFECTIVE_PARENT_BRANCH="${PI_SIDE_PARENT_BRANCH:-$LOCK_PARENT_BRANCH}"
# Nested side agents integrate into their parent agent's branch (checked out in
# PARENT_ROOT, which is the parent agent's worktree), not main.
MAIN_BRANCH="${EFFECTIVE_PARENT_BRANCH:-MAIN_BRANCH_VALUE}"

BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
if [[ "$BRANCH" == "HEAD" ]]; then
  BRANCH=""
fi

if [[ -z "$PARENT_ROOT" ]]; then
  echo "[side-agent-finish] Missing parent checkout path (neither PI_SIDE_PARENT_REPO nor .pi/active.lock provided it)."
  exit 1
fi

if [[ -z "$BRANCH" ]]; then
  echo "[side-agent-finish] Could not determine current branch."
  exit 1
fi

LOCK_DIR="$PARENT_ROOT/.pi/side-agents"
LOCK_FILE="$LOCK_DIR/merge.lock"
mkdir -p "$LOCK_DIR"

MERGE_LOCK_TIMEOUT=120

iso_now() {
  date -u +"%Y-%m-%dT%H:%M:%SZ"
}

acquire_lock() {
  local payload started elapsed
  payload="{\"agentId\":\"$AGENT_ID\",\"pid\":$$,\"acquiredAt\":\"$(iso_now)\"}"
  started=$(date +%s)
  while true; do
    if ( set -o noclobber; printf '%s\n' "$payload" > "$LOCK_FILE" ) 2>/dev/null; then
      # Only from here on is the lock ours to remove.
      trap release_lock EXIT
      return 0
    fi
    elapsed=$(( $(date +%s) - started ))

    if [[ -f "$LOCK_FILE" ]]; then
      local holder_pid
      holder_pid="$(grep -o '"pid":[0-9]*' "$LOCK_FILE" 2>/dev/null | head -n 1 | grep -o '[0-9]*' || true)"
      if [[ -n "$holder_pid" ]] && ! kill -0 "$holder_pid" 2>/dev/null; then
        echo "[side-agent-finish] Removing stale merge lock (pid $holder_pid no longer running)."
        rm -f "$LOCK_FILE"
        continue
      fi
    fi

    if [[ "$elapsed" -ge "$MERGE_LOCK_TIMEOUT" ]]; then
      echo "[side-agent-finish] Timed out after ${MERGE_LOCK_TIMEOUT}s waiting for merge lock."
      echo "[side-agent-finish] Stale lock? Inspect: $LOCK_FILE"
      exit 3
    fi
    echo "[side-agent-finish] Waiting for merge lock... (${elapsed}s / ${MERGE_LOCK_TIMEOUT}s)"
    sleep 1
  done
}

release_lock() {
  rm -f "$LOCK_FILE" || true
  trap - EXIT
}

while true; do
  echo "[side-agent-finish] Reconciling child branch: git rebase $MAIN_BRANCH"
  if ! git rebase "$MAIN_BRANCH"; then
    echo "[side-agent-finish] Conflict while rebasing $BRANCH onto $MAIN_BRANCH."
    echo "Resolve conflicts (git status / git rebase --continue), then rerun .pi/side-agent-finish.sh"
    exit 2
  fi

  acquire_lock

  set +e
  (
    cd "$PARENT_ROOT" || exit 1
    current="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
    if [[ "$current" != "$MAIN_BRANCH" ]]; then
      if [[ -n "$EFFECTIVE_PARENT_BRANCH" ]]; then
        echo "[side-agent-finish] Parent checkout $PARENT_ROOT is on '$current', not '$MAIN_BRANCH' (parent session archived / slot reused?)."
        echo "[side-agent-finish] Refusing to touch it. Escalate: the parent's work must be integrated by hand."
        exit 4
      fi
      git checkout "$MAIN_BRANCH" >/dev/null 2>&1 || exit 1
    fi
    git merge --ff-only "$BRANCH"
  )
  merge_status=$?
  set -e

  if [[ "$merge_status" -eq 4 ]]; then
    release_lock
    exit 4
  fi

  release_lock

  if [[ "$merge_status" -eq 0 ]]; then
    echo "[side-agent-finish] Success: fast-forwarded $MAIN_BRANCH to include $BRANCH in parent checkout."
    # Keep .pi/active.lock: the session may continue working after a merge;
    # pasky.side-agents releases the lock automatically when the session is archived.
    exit 0
  fi

  echo "[side-agent-finish] Parent fast-forward failed (likely $MAIN_BRANCH moved)."
  echo "[side-agent-finish] Retrying rebase reconcile loop..."
  sleep 1
done
```

#### Option B: Pull Request policy

```bash
#!/usr/bin/env bash
set -euo pipefail

read_lock_field() {
  local field="$1"
  [[ -f ".pi/active.lock" ]] || return 0
  node -e '
    const fs = require("fs");
    try {
      const data = JSON.parse(fs.readFileSync(".pi/active.lock", "utf8"));
      const v = data[process.argv[1]];
      if (typeof v === "string") process.stdout.write(v);
    } catch {}
  ' "$field" 2>/dev/null || true
}

LOCK_PARENT_BRANCH="$(read_lock_field parentBranch)"
EFFECTIVE_PARENT_BRANCH="${PI_SIDE_PARENT_BRANCH:-$LOCK_PARENT_BRANCH}"
MAIN_BRANCH="${EFFECTIVE_PARENT_BRANCH:-MAIN_BRANCH_VALUE}"

BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
if [[ "$BRANCH" == "HEAD" ]]; then
  BRANCH=""
fi

if [[ -n "$EFFECTIVE_PARENT_BRANCH" ]]; then
  echo "[side-agent-finish] Publishing parent branch $MAIN_BRANCH for a stacked PR..."
  git push origin "$MAIN_BRANCH"
fi

echo "[side-agent-finish] Pushing $BRANCH..."
git push -u origin "$BRANCH"

echo "[side-agent-finish] Opening pull request against $MAIN_BRANCH..."
gh pr create --base "$MAIN_BRANCH" --head "$BRANCH" --fill
```

---

## Phase 3: Report

Tell the user which files were created, updated, or skipped (including the backup at `.pi/side-agents/agent-start~/SKILL.md`), remind them that `.pi/side-agent-*` files stay untracked, and summarize how to use side agents in Pi Roam:

- Toggle **Side agent** (`Cmd+S` / `Ctrl+S`) on *"What do you want to do?"* to start any new session in an isolated pooled worktree (remembered per project).
- Review diffs directly in Pi Roam's **Changes** pane; once satisfied, say *"LGTM, merge"* to run `.pi/side-agent-finish.sh`.
- **Archive** the session when done — `pasky.side-agents` releases `.pi/active.lock` automatically so the worktree slot returns to the pool (and **Restore** from Archive brings the branch back seamlessly).
- Ask any session's agent to orchestrate parallel child side agents using `pasky__side_agents__tools` (`start`, `send`, `status`, `stop`, `list`, `archive`) — child replies, errors, and stops are delivered back automatically.
