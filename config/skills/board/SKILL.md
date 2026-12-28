---
name: board
description: Convene a board of frontier models from different labs that work a hard problem independently, cross-examine each other, and hand back a decision memo — instead of asking the user. Use for deep design/strategy decisions, "what should we do about X", ideation, root-cause puzzles, or when the user says "advisory board", "ask the board", "dueling models", "let the models discuss".
---

# Board

Models from different labs have different blind spots; their disagreement is
information. Two roles, neither has opinions on the merits:

- **Convener** — the session the user asked (you, unless you were started as
  chair). Does §1, hands off to a chair, then §6. It holds the user's context;
  everything in between is mechanical.
- **Chair** — a side agent that runs §2–§5 (seats, rounds, memo), applying
  the rules mechanically and reporting what survived.

## 1. Convene (decide alone, don't ask)

Write a short charter to `BOARD/charter.md`:

- **Question** — one sentence, plus what decision/action it feeds.
- **Shape** — pick one:
  - *ideas* ("what could we do?") — 5–7 proposals per seat
  - *decide* ("A or B or…?") — 3–5 options, always incl. do-nothing/baseline
  - *diagnose* ("why does X happen?") — 3–5 hypotheses (need not be exclusive,
    incl. "the framing is wrong"), each with a discriminating test
  - *estimate* ("how much / how likely?") — one number per seat, with an
    interval, its assumptions, and what it's most sensitive to; across the
    rounds the seats argue every difference between their numbers until they
    convince each other (§3)
- **Seats** — the roster below, unless the user names seats. Roster entries
  are `pasky.modes` presets, passed to `start` as `mode`. Seat name = short
  model name (fable, astra, …), not the mode name (mode names imply rank).

  **Current roster:** `best` (Claude), `deep` (GPT), `oracle` (Gemini).

  Roster principle (for when the user asks to revise it): one seat per
  frontier lab with genuinely different training. Never two seats from the
  same lab (e.g. not Opus next to Fable), and no seat whose model is strictly
  dominated by the others: a weaker extra seat adds noise, not perspective.
- **Context** — seats can't see your conversation. Write `BOARD/context.md`:
  the relevant facts and user preferences from the conversation, and absolute
  paths into the main checkout for everything they must read (their worktrees
  contain only committed HEAD — no uncommitted files, empty submodules).

Only ask the user if the question itself is ambiguous enough that seats would
answer different questions. Otherwise start the chair (no `mode`: it runs your
model):

```js
return await tools.pasky__side_agents__tools__start({
  branchHint: "board-chair-<word>",
  description: "You are the chair of the board in <BOARD>. Read ~/.config/pi/skills/board/SKILL.md and run §2–§5. Don't ask the user anything. When memo.md is written and the seats are archived, notify your parent with pasky__side_agents__tools__send({ target: 'parent', message: 'Memo ready: <BOARD>/memo.md' }), then stop.",
});
```

Tell the user briefly what you convened and **end your turn**: ignore any early
turn-1 "seats started" auto-report from the chair, and run §6 once the chair
messages you that `memo.md` is ready. Don't block or poll. If the user asks
meanwhile, look at `BOARD` and at `pasky__side_agents__tools__status` / `list`.

Side agents need a git repository and nest at most 3 deep. Starting from depth 2
there is no room for a chair plus seats: be the chair yourself.

## 2. Mechanics (chair)

- `BOARD=~/.pi/boards/<YYYYMMDD>-<slug>/` — absolute, outside any worktree;
  add a suffix if it already exists.
- Seats are side agents, not subagents: each gets its own worktree for
  experiments and a session the user can open and read. Start each with
  `pasky__side_agents__tools__start({ mode, branchHint: "board-<seat>-<word>",
  description })`; description = seat rules below + charter path + phase 1. Keep
  the returned `session` ids and current phase/round state in `BOARD/seats.json`.
- Each round: write instructions to `BOARD/prompts/<NN>-<seat>.md`, then call
  `pasky__side_agents__tools__send({ target: session, message, steer: false })`
  with a one-liner pointing at it (`steer: false` queues cleanly without
  interrupting any late wrap-up).
- **Barrier (event-driven — never poll):** after starting the seats or sending a
  round's prompts, **end your turn**. Each seat's final answer, failure, or stop
  is delivered back to you automatically. Track per-seat completion for the
  current phase/round in `BOARD/seats.json` — a seat is done **only when both**
  its own completion report for this phase/round has arrived **and**
  `test -s <expected-file>` passes (`BOARD/items/<seat>.md` for phase 1,
  `BOARD/rounds/<NN>-<seat>.md` for discussion rounds):
  - Never treat another seat's file as done before that seat's own completion
    report arrives (it may still be revising a draft).
  - If a seat reported completion without writing a non-empty file, nudge it
    once via `pasky__side_agents__tools__send({ target, message })` and end your
    turn.
  - If a seat failed, stopped, or archived (`dead`), mark it dead, continue with
    ≥2 seats, and say so in the memo.
  - If a seat has been silent unusually long, inspect it once with
    `pasky__side_agents__tools__status({ target })` (never loop).
  - Advance to the next round (or §5) only once every live seat is marked done
    for the current phase/round; otherwise end your turn and wait for the
    remaining seat reports.
- Read seats' Position blocks by default; open full posts only where a crux
  needs it.
- End: once `BOARD/memo.md` is written, `pasky__side_agents__tools__archive({ sessions })`
  the seats (nothing to merge; the user can restore them), then send the memo
  path to your parent via `pasky__side_agents__tools__send({ target: "parent", message })`.

Seat rules (include in every kickoff):

> You are seat `<seat>` on an advisory board of models from different labs.
> Discussion only: never commit, merge, or edit the project (project
> AGENTS.md rules about committing don't apply to you) — except throwaway
> experiments in your own worktree when a phase asks for evidence. Read
> project files via the absolute paths in `BOARD/context.md`. Write only the
> file you are told to, under `BOARD`. Do not read other seats' files until a
> phase gives you their paths, and never read or message other seats. Leave your
> worktree clean after each phase. Be specific and concrete; keep round posts
> short, roughly 700 words — a guide, not a limit to trim to (everyone re-reads
> them every round; phase-1 items aren't capped). Never concede just because
> others disagree — only to a named argument or evidence. When done with a
> phase, finish with a 1-line confirmation naming the file you wrote (your final
> answer is delivered to the chair automatically) and wait for the next prompt.

## 3. Phases

**Phase 1 — Independent work** (blind) → `BOARD/items/<seat>.md`
Study the context, produce items per shape, ids `<seat>-<n>`. In *ideas* and
*decide*, at least two must be ones you expect the other seats *won't* come
up with. Each item: what, why, and how it could fail.

**Phase 2 — Discussion**, in rounds → `BOARD/rounds/<NN>-<seat>.md`
Lockstep: every seat posts round N before anyone sees round N (no anchoring
on whoever speaks first). Each round, a seat reads the items and earlier
rounds (from round 3: the previous round in full, older ones via their
Position blocks), then writes:

- **Round 1 — cross-examination:** for every other seat's item, give a
  **fatal flaw** only if you have a specific, checkable one, and rate
  **upside** if it works, **probability** it works, **cost** (1–10 each; a
  scaffold to force commitment, never aggregated). *estimate:* say which
  assumptions you reject and give your revised number instead. *diagnose:*
  rate the tests, and run any cheap one (< 10 min, no installs, own
  worktree) before round 2.
- **Later rounds — debate:** answer objections aimed at you — refute, patch a
  narrow defect in place, or concede naming the flaw. If addressing an
  objection would cut the item's upside or scope or blend in another seat's
  approach, **fork** it as a new `<seat>-<n>`; the original stays alive.
  Press your objections that went unanswered; address seats by name; propose
  new items the discussion revealed; check cheaply checkable cruxes and post
  the result. **If you don't champion the most-championed item, try to kill
  it** by testing its decisive premise. *estimate:* every gap between your
  number and another seat's is an open objection, however small: name the
  argument or evidence that makes yours right and theirs wrong, or move
  yours. A gap nobody argues is not agreement.
- **Every round ends with a Position block:** your **champion** (one item,
  any seat's, plus its **drop-condition** — the finding that would make you
  abandon it), ≤ 2 compatible **co-picks**, items you consider dead (with the
  flaw), open cruxes; *estimate:* your current number(s) and, for each gap
  to another seat, the reason you haven't moved. Switching champion requires
  a named reason. In the
  last round, add a ≤ 80-word pitch for your champion and its strongest
  objection.

Between rounds you moderate — steer attention, never take positions. After
round 1, map obvious duplicates to one id (authors may object). Note in the
next prompt e.g. "X and Y talk past each other on <crux>", "<item> hasn't
been examined", "<seat>'s objection to <item> is still unanswered" (ask once).
*estimate:* list every remaining number gap by seat ("fable 46 vs astra 42:
astra's reason not yet answered by fable") so none is left unargued.

Run at least 2 rounds, at most 5 (*estimate:* at most 7). Stop when no
Position block changed and no new evidence was posted; if a seat named a
feasible check, run one more round for it. *estimate:* don't stop while a
number gap is still unargued.

## 4. Synthesis rules (apply mechanically)

1. **Independence first** — never let seats see each other before phase 2,
   nor the current round before it closes.
2. **Conviction beats consensus** — every final champion and co-pick is a
   finalist; no endorsement counts, no averaged scores. A big spread between
   seats marks a crux, not a weak item.
3. **Ideas die only by a fatal flaw**: the author conceded, or a posted check
   or counterexample (a logical one counts) went unrefuted after one response
   round. Never by majority or silence. For an unresolved objection against a
   finalist, the third seat rules `sustained`/`refuted` in one sentence; the
   finalist stays, tagged `[Disputed: <flaw>]` (or `[Unanswered: <flaw>]`).
4. **Premise audit** — a non-author must have inspected each finalist's
   decisive premise (source, check, or run) and stated what that does and
   doesn't establish. Otherwise tag it `[Conditional on <premise>]`. Ask for
   the missing audits in the last round.
5. **Fork, don't blend** — compatible finalists form a slate; rival ones are
   presented side by side with the seats' own "if X → A, if Y → B" conditions.
   Never merge them into a compromise.

## 5. Memo → `BOARD/memo.md` (chair), then stop

- **Bottom line** — *estimate:* first the board's number, i.e. where the seats
  converged; if numbers still differ after every gap was argued, show them
  side by side with each side's final argument — that is a real crux, not
  noise. Then the finalists (slate and/or forks): who championed each,
  the seat's verbatim pitch, its downside, its tags. No "safe pick" labels —
  likely-to-work is not the same as safe.
- **Cruxes for the user** — only questions of preference/values the board
  can't settle: "if you value X → A; if Y → B". Factual cruxes are not for
  the user; say how they were (or can cheaply be) checked.
- **Killed** — item, the fatal flaw, who raised it (one line each).
- **Dissent** — the strongest unresolved objection, in its author's words.
- **Next step** — the cheapest experiment, usually a champion's
  drop-condition.

## 6. Deliver (convener)

When the chair says the memo is ready: read `memo.md` (not the rounds),
spot-check the decisive factual claims of the finalists yourself, summarize the
memo to the user, then `pasky__side_agents__tools__archive` the chair.
