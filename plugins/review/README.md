# Review changes

Ask a fresh reviewer to critique committed changes, independently of the current conversation.

- **Cmd+K → Review changes…** in the main conversation. Press Enter for `HEAD~1..HEAD`, or type `[-mode name] [ref or range] [extra focus]`, e.g. `-mode smart origin/main...HEAD check migration safety`. The command closes the menu and runs independently of chat. Follow the reviewer in the subagent bar. A completed review returns to the original conversation as a follow-up, starting a turn. Failures after launch are recorded without starting a turn.
- **Agent tool** `review({ since?, mode?, prompt? })`: a sequential, main-only tool. It waits for a native one-shot subagent and returns the findings directly, without also sending a follow-up.
- **Composer `/review` suggestion**: pick it to insert an editable request to the agent to call the tool. This is not a slash send handler: Pi Roam reserves its single slash rewrite for prompt templates. Use Cmd+K for a background review.

## Reviewer and scope

The nearest readable `pasky.modes` presets are optional. The default is `deep`, or `smart` when already using `deep` (including its thinking level) or Astra. If the preset is missing, search the session's available models for GPT (prefer Astra) or Claude (prefer Opus) respectively. With neither a matching preset nor a matching family the automatic choice uses the current model, identified without a mode label. An explicit unknown or unavailable mode fails instead. A configured mode can use a paid provider.

A ref means `ref..HEAD`; `A..B` compares endpoints and `A...B` reviews B since the merge base. The worker pins commits and passes a bounded log and diff (6,000 and 48,000 characters, with truncation marked). Extra focus always augments the baseline review. No staged or uncommitted changes are included. The reviewer can inspect more with `read` and `bash` on the session's machine. The instruction not to edit is not a sandbox; use on trusted repositories. Both paths require an available folder, Git, bash and subagent permissions.
