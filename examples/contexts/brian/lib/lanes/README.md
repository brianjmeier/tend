# Lanes

One store over one source, worked by lanes with workers, remembered by Tend.
The Pull requests and Backlog contexts are both this shape; what differs
between them is the source and the words.

```
rules ← memory ← lane ← store
```

- **rules.ts** — a rule is a named question that carries its reason; a table
  is read top-down and `pick` is total (the last entry always holds).
- **memory.ts** — what only Tend knows about a subject: the session on it, a
  worker's question, Brian's words, a drafted `D`, the stamp a lane handled
  it at and which lane, a mute, a press. `remember` folds an `Outcome` in;
  `presses` are Brian's. One versioned file holds the switches and every
  memory.
- **lane.ts** — a lane is a name, a switch, rules and one way to work.
  `memoryRules(stampOf)` are the rules the memory answers (`isNotMuted`,
  `isNotBusy`, `hasNoDraft`, `isNotHandledBy(lane)`, `isNotGivenUp`,
  `isAllowed`); the source's rules come first in every lane, the switch last.
  `startWorker` wakes the remembered session or delegates a new one.
- **store.ts** — the tick: refresh when due (60 s → 120 s → 240 s while the
  fingerprint holds; a press quickens), sync the roster, settle reports, count
  a silent stop as a failure, reap stalled sessions, run every lane in order
  within capacity. `press` runs a lane under ask and shows a refusal on the
  row. A `Source` says how to read, build, key, stamp and ghost a subject; a
  `Pace` lets a priced source stretch the cadence.

## What a context keeps for itself

The facts and how to read them (`facts.ts`, `PULLS_QUERY`, the Linear
adapter), the rules over those facts, the briefs, the situation table and the
page, and any press only its subject has — `post`, `setDraft`, `autoMerge`,
`file`. The PRs' stack tree is its `build` and `order`; its GitHub budget is
its `Pace`.

## Two things the second context taught the first

- `handledAt` is a stamp *and a lane*. PRs never needed the lane because Fix
  and Review partition the PRs; Groom and Start work one ticket in turn, and
  a groomed ticket is not a started one. A memory naming no lane is every
  lane's, so older files read as before.
- A subject's remembered session is woken, not replaced, whichever lane wakes
  it: the groom worker that wrote the brief is the one told to do the work.
