# Lanes

One store over one source, worked by lanes with workers, remembered by Tend.
The Pull requests and Backlog contexts are both this shape; what differs
between them is the source and the words.

```
rules ← memory ← lane ← store        tree (imports nothing; safe in a view)
```

- **rules.ts** — a rule is a named question that carries its reason; a table
  is read top-down and `pick` is total (the last entry always holds). A rule
  made with `wait` refuses in a way time lifts: a press stands pending behind
  it (`waits`) instead of failing (`stops`).
- **memory.ts** — what only Tend knows about a subject: one session per lane,
  the stamp each lane handled it at, the `refs` handling left on it (a
  builder's pull request, kept after the builder is gone), a worker's
  question, Brian's words, a drafted `D`, a mute, a press and the lane it was for (`pressedFor`: only
  that lane reads the subject as pressed — two lanes may share one subject),
  a waiting proposal (`wants`), the stamp each workerless lane last `acted`
  at, when Tend last changed the subject on the source (`actedAt`), and
  Brian's `watch` on it (the mode it runs at whatever the switch; Watch and
  Mute are opposite words, each press ends the other). `remember(memory,
  outcome, lane)` folds an `Outcome` in under the lane whose worker it is;
  `presses` are Brian's. One versioned file holds the switches and every
  memory; `decodeState` folds an older file's one `session`/`handledAt` in
  (`legacyLanes`: a session no lane claims goes to the lane that handled or
  was pressed for it, else the first; a stamp no lane claims was every lane's)
  and its stamps kept under their own names (`legacyStamps: { nudgedAt: "nudge" }`).
- **lane.ts** — a lane is a name, a switch, rules and one way to work.
  `memoryRules({stampOf, source})` are the rules the memory answers
  (`isCaughtUp` — a wait: a read older than Tend's last act on the subject
  answers nothing yet — `isNotMuted`, `isNotBusy`, `hasNoDraft`,
  `isNotHandled(lane, {durable})`, `isNotGivenUp`, `isAllowed`); the source's
  rules come first in every lane, the switch last.

  **The read lags Tend's own acts.** The loop ticks every 30 s; the source
  is read on the cadence. A tick between two reads decides on the read the
  last tick acted on — the review bot asked eight times on one PR. So the
  store stamps every subject it builds with when its read began (`readAt`),
  every write to the source goes through the store's `acting` (the context
  wraps its source's write functions once, where its Io is built — nothing
  else holds an Io), an `acted` outcome or a `handled` one that `acted`
  stamps on its own, and `isCaughtUp` stands first in every lane of a
  source Tend writes to. The rule cannot be forgotten per lane or per verb:
  a new verb that writes through the wrapped Io is covered. The stamps are
  ordered by what happened, not the clock alone — an act is after the last
  read began, a read after the last read — so two in one millisecond still
  read in order. What a tick does once behind an act is the `Pace`'s
  `afterAct`: `read` the source again at once, before the lanes look, so
  they see the act in the same tick (Backlog — Linear prices nothing), or
  `wait` for the cadence (prs — GitHub's hour is priced).
  `startWorker(subject, lane, …)` wakes the lane's own session, else the one
  the store's `handoff` hands over, else delegates a new one.
- **store.ts** — the tick, one at a time (a second tick meanwhile joins the
  one under way — a start takes minutes): refresh when due (60 s → 120 s →
  240 s while the fingerprint holds; a press quickens), sync the roster,
  settle reports (told which lane's session filed), count a silent stop as a
  failure, reap stalled sessions, run every lane in order within capacity,
  each lane reading a subject under Brian's `watch` on it else its switch. A
  pending press fails on a stop and stands behind a wait. `press` runs a lane
  under ask and shows a refusal on the row; `go` is the press of the lane
  that asked. `acting(write)` wraps a function that changes a subject on the
  source so the act is stamped; an `acted` outcome, or a `handled` one that
  `acted`, stamps on its own. A `Source` says how to read, build, key, stamp and ghost a subject;
  a `Pace` lets a priced source stretch the cadence.
- **tree.ts** — `forestOf(rows, {keyOf, parentOf})`, `flatten`, `countOf`:
  rows nested under the row they belong to. The context puts its own
  isolation and orders on top (prs: a stack goes whole to its most urgent
  plate; backlog: a sub-issue nests only on its parent's plate).

## What a lane may say about itself

- `ownsSessions` (default true) — a lane whose sessions belong to another
  context (Backlog's builders are Workers') remembers them and reads them off
  the roster, but the store never stops, reaps, retires or counts a quit of
  one, and Stop leaves them be. A session asked for through a request is
  remembered by its `handle` until the roster names its id.
- `asksBeforeStarting` (default false) — under ask, the lane records what it
  wants (`{kind: "wants", by: lane}`) and the row says `wants to spec` with
  Go, instead of starting and asking before it posts (prs's ask). One
  proposal per subject; a press goes ahead; a proposal the lane no longer
  makes is withdrawn.
- `modeOf(switches, subject)` — the lane's mode for one subject where it is
  not simply its switch's: Backlog's spec lane runs in auto for a ticket
  Start would take under auto.
- `isNotHandled(lane, {durable: true})` — the lane's work stands until a press
  or a worker undoes it (specced), never a stamp comparison; without
  `durable`, handled at this stamp (fixed at this head).

## The handoff seam

`handoff(fromLane, toLane, subject)` answers which other lane's session a lane
goes on with when it has none of its own. The lib ships `fresh` (never — every
lane starts its own); prs keeps its rule as one function in its store — a PR's
session is woken whichever lane wakes it. A handed-over session moves lanes
(`started.from`). Continuity, compaction, prototype-first: one function swap.

## What a context keeps for itself

The facts and how to read them (`facts.ts`, `PULLS_QUERY`, the Linear
adapter), the rules over those facts, the briefs, the situation table and the
page, and any press only its subject has — `post`, `setDraft`, `autoMerge`,
`update`. The PRs' stack tree is its `order` over `tree.ts`; its GitHub
budget is its `Pace`.
