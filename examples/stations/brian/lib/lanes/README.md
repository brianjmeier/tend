# Lanes

One store over one source, worked by lanes with workers, remembered by Tend.
The Pull requests and Backlog stations are both this shape; what differs
between them is the source and the words.

```
rules-engine ← memory ← lane ← store        tree (imports nothing; safe in a view)
                memory ← roster ↗            mailbox (imports nothing)
```

- **../rules-engine/rules.ts** — a rule is a named question that carries its reason; a table
  is read top-down and `pick` is total (the last entry always holds). A rule
  made with `wait` refuses in a way time lifts: a press stands pending behind
  it (`waits`) instead of failing (`stops`).
- **memory.ts** — what only Tend knows about a subject: one session per lane,
  the stamp each lane handled it at, the `refs` handling left on it (a
  builder's pull request, kept after the builder is gone), a question for a
  person to decide (a failure the station meets while settling is no
  question: it settles as a failure retrying cannot fix, `error.retryable:
  false`, so the lane gives up and the trouble reaches `onStuck`; one written
  before questions carried options reads with none), the words for the next brief with who said them (`instruction:
  Said` — the person, an agent named by its callsign, or the station phrasing
  work such as a builder's questions sending the subject back; words written
  before they named a speaker, or an agent's before it carried a callsign,
  read as the station's), which sessions already heard the person's words
  (`heardWords`), a drafted `D`, a mute, a press and the lane it was for (`pressedFor`: only
  that lane reads the subject as pressed — two lanes may share one subject),
  the stamp each workerless lane last `acted` at, when Tend last changed the
  subject on the source (`actedAt`), and the worker's last word on
  `landing` its work — `{by, stamp, land, why, verdict?}`: whether it landed or held
  for a person's eyes, one specific sentence why, and the verdict where the
  lane's work is a judgment (a review's APPROVE), kept so a row says the
  reason and the verdict and never a setting (`hasLandedAt` · `isHeldAt`), a
  person's release of held work to its worker (`released`: `{by, stamp}`,
  written by `presses.release`, read by `isReleasedAt`; a released hold is not
  held, and it ends only when that lane's worker reports, asks or fails), and a
  report the station could not read (`refusal`: `{why}`, written by
  `refused`, taken off by `heard` — the next report read — or a press or
  stop, never by the quit, the wake or the moved stamp that follow it; while
  it stands, every brief its lane sends asks for the report again,
  `reaskOf`). The rail is
  `Mode = off · on`. `remember(memory, outcome, lane)` folds an `Outcome` in
  under the lane whose worker it is — a `handled` or `drafted` outcome may
  carry a `landing`, a `handled` may keep the draft that stands (`keepDraft`:
  another lane's work is no answer to it), and one that carries none leaves the last word standing
  unless it is the same lane's newer word at the same stamp, which supersedes
  it; `presses` are the person's. One versioned file holds the
  switches and every memory; `decodeState` reads a `true`, `ask` or `auto`
  switch as `on`, drops the fields of gone features (`watch`, `wants`,
  `reportedAt`, a refusal's `at`),
  folds an older file's one `session`/`handledAt` in (`legacyLanes`: a
  session no lane claims goes to the lane that handled or was pressed for
  it, else the first; a stamp no lane claims was every lane's) and its
  stamps kept under their own names (`legacyStamps: { nudgedAt: "nudge" }`).
  `LedgerRecord` is the line the ledger keeps per landing or hold. A failure
  that carries no reason is filed as `quit without reporting` or `stalled
  without a word`. Each lane keeps its own failure (`failures[lane]`: the
  stamp, how many times, why, whether retrying can help), so a lane gives up
  on its own (`hasLaneGivenUp`) and `givenUpAt` names which lanes gave up at a
  stamp; `hasGivenUp` is any of them. Any settled outcome clears them all. A
  memory from before failures were kept per lane reads with none. A retirement keeps only
  the stamps, the moments and the mute.
- **A turn's end, not its report, decides failure.** A worker that stops
  running is settled by the session's `turnEnd` (Tend's glance). A turn that
  ended by itself, or a program that exited 0, having moved the subject's
  facts since it was woken, is no failure — the store lets its assignment go
  and the obligations table decides from the facts whether work is still
  owed; a turn the person interrupted from the chat is never one. A turn that
  ended by itself with nothing moved is a strike: each wake, each turn
  the roster sees begin (one the person starts in the chat included), and
  each time the person's own words reach a running worker (its last prompt
  moves; a station's brief or another agent's mail moves only its input
  revision and keeps the stamp), stamps
  the session with the source's `progressOf(subject)` (`progress`), and an
  end at the same progress, judged on a read begun after the end was seen, counts
  toward giving up as the worker's own `failed` reason when it filed one, else
  `its turn ended with nothing changed`. A Tend interrupt, a non-zero exit, an
  error, a stall or a worker gone from the roster is a failure too, named by
  how it ended (`its program exited with code 1`, `its turn was
  interrupted`). A report is the worker's word; it never decides this. A station that reads a worker's "I failed" as a word only
  settles it as `noted`: memory, ledger and bindings stay as they were (a
  Push held for the person ends its release), and the turn end that follows
  is settled as if no report had come.
- **lane.ts** — a lane is a name, a switch, rules and one way to work.
  `memoryRules(stampOf, source)` are the rules the memory answers
  (`isCaughtUp` — a wait: a read older than Tend's last act on the subject
  answers nothing yet — `isNotMuted`, `isNotStopping` (a wait: a turn told to
  end), `isNotBusy`, `hasNoDraft`,
  `isNotHandled(lane, {durable})`, `isNotGivenUp`, `isAllowed`); the source's
  rules come first in every lane, the switch last. A lane's `hears` rules
  are what the subject must pass before its worker is handed words that are
  not the person's own (an agent's, the station's); a press or say that
  fails them is refused with their reasons.

  **The read lags Tend's own acts.** The loop ticks every 30 s; the source
  is read on the cadence. A tick between two reads decides on the read the
  last tick acted on — the review bot asked eight times on one PR. So the
  store stamps every subject it builds with when its read began (`readAt`);
  the store builds the Io from the station's, with every function that
  changes a subject on the source wrapped in its `acting` (`StoreSpec.io`
  as a function of it — nothing else holds an Io); an act Tend was told of
  rather than made — a worker's push, a `handled` outcome that `acted` —
  is stamped off its outcome; and `isCaughtUp` stands first in every lane
  of a source Tend writes to. The rule cannot be forgotten per lane or per
  verb. One monotonic stamp orders acts and reads even within a
  millisecond. What a tick does once behind an act is the `Pace`'s
  `afterAct`: `read` — the act quickens the next read, which the tick makes
  before the lanes look, so they see the act now (Backlog — Linear prices
  nothing) — or `wait` for the cadence (prs — GitHub's hour is priced).
  `startWorker(subject, lane, io, { brief, instruction, stamp, branch, … })` wakes the lane's own session, else the one
  the store's `handoff` hands over, else delegates a new one, briefs it, and
  then relays the person's own words in `instruction` as their own turn
  (`personsWords`), once to each session: the started outcome's `relayed`
  records the session in `heardWords`, so a session re-briefed mid-round does
  not hear them again while a new one does. Words anyone else left are the
  brief's to carry (`othersWords`), an agent's under its callsign
  (`<callsign> says:`) and the station's as they are. Its draft and
  lane types are the subject's (`DraftOf`, `LaneOf`), so the lane it is asked
  for is checked against the subject's lanes and no caller spells them. `LaneIo`
  carries `ledger.append` beside the file, the roster and the workers.
- **roster.ts** — a memory's sessions as the daemon's roster shows them now:
  `withRoster` brings the listed ones up to date (named by id, running or
  not, `seenLive`, the diagnostics' error), and `quitsSince(before, synced,
  isOwned)` names the sessions of our own lanes that stopped without a
  report or left the board since the last read — the store settles each as a
  failure.
- **store.ts** — the tick, one at a time (a second tick meanwhile joins the
  one under way — a start takes minutes): refresh when due (60 s → 120 s →
  240 s while the fingerprint holds; a press quickens), sync the roster,
  settle reports (told which lane's session filed), count a silent stop as a
  failure — a session that had filed its report is marked `reported` while the
  roster still shows it running, and its stop is the rest that report settled
  to; a failure keeps the question the way it keeps the draft — reap stalled
  sessions, run every lane in order within capacity,
  each lane reading a subject under its switch. A pending press fails on a
  stop and stands behind a wait. `press` is `on` for that one subject: it
  runs the lane past its switch and shows a refusal on the row, and a
  press that `asks` marks its words as a request of their own (`asked`)
  until the press settles; `say`
  hands words to the worker the lane would wake, or keeps them for the
  worker to come, and presses nothing; `tell`
  sends words to the worker a lane holds the subject with (Push it · Open
  the pull request), whoever owns the session; `reopen(key, route)` starts a
  route's next generation (its held work let go), so its obligations are owed
  afresh. Every outcome that carries a
  `landing` is appended to the ledger (`spec.ledger`: the station's name
  and the subject as a record names it) once it has folded into the memory
  and been written. A line the ledger refuses is kept in the subject's
  `unledgered` lines and written again on the `ledger` trouble's ladder
  until the ledger takes it. It costs nothing else.

  **One subject's failure stays with that subject.** The station's own steps
  on a subject — starting a lane, settling a report or a quit, acknowledging
  a report, halting a stalled worker, writing the ledger — run apart: one that
  throws is written on that subject in its `troubles`, one per kind and lane
  (`{kind: start · settle · ack · halt · stop · effect · ledger · worker ·
  report · station · pass, lane, at, since, attempts, retryable, why, wait,
  routed}`). It is logged through `io.warn`, and the pass goes on to every
  other subject. Each trouble keeps its own ladder and its own `routed` mark, so
  two steps failing on one subject never reset each other. The step that
  failed clears its own trouble when it next succeeds. Trouble also ends
  once its step no longer runs:
  - a `settle`, `ack` or `halt` trouble whose lane has no session;
  - a `ledger` trouble with no line left in `unledgered`;
  - a `stop` trouble with no session left in `unstopped`;
  - a `worker` or `report` trouble once its lane has not given up at the
    current stamp;
  - any other trouble once it has waited out its ladder and the subject's
    stamp has moved past `at`.

  A whole-memory
  `write` keeps every trouble. A failed step waits out a ladder counted in
  passes (`wait`: it runs again 1, 2, 4, 8… passes later, capped at
  `TROUBLE_ATTEMPTS`). A start the lane's work refused counts on the same
  ladder, so a refused start is not tried, nor its claim comment posted, on
  every pass. A session whose stop was refused is kept in `unstopped`. It is
  stopped again on the ladder while it is on the roster, including after a
  restart, and dropped once it leaves. A step the station runs
  itself outside a lane's work goes through the store's `step(subject, lane,
  work, success)`, `fail(subject, lane, why)` and `clear(subject, lane)`, and
  is `station` trouble on the same ladder. A step that throws `CannotRetry`
  is trouble retrying cannot fix, and waits from the first at the ladder's
  widest step. A start the daemon refuses because the brief's message body
  is too large is such trouble: the brief will not shrink by retrying. An acknowledgement the mailbox took but
  memory never recorded is dropped once the report has left the mailbox, and
  its `ack` trouble ends with it.

  **A standing assignment is never duplicated.** A start that finds an
  assignment already standing at its route, scope and generation leaves the
  lane alone while a session on the board is bound to it. With nothing live
  holding it, the orphan is given up and one assignment begins for all that
  is owed, so the start never fails on it.

  **Nothing is left stuck.** A lane whose worker failed until it gave up is
  `worker` trouble at that stamp (each later failure there renews it, and it
  ends once the lane is no longer given up); one the station failed itself
  while settling (`error.category: "station"`, such as a report it could not
  take) is `report` trouble, whose `why` is the station's own words. The
  failure keeps which it was (`by: worker · station`; one written before it
  said so reads as the worker's), so trouble noted again after a restart
  keeps its kind, and a lane holds one given-up trouble at a time. A lane that gave up before the
  store kept trouble gets its `worker` trouble on the first pass that reads
  it. Trouble is stuck when retrying cannot fix it or the ladder ran out
  (`isStuck`). At the end of each pass, the store hands every stuck, unrouted
  trouble to the station's `onStuck(subject, trouble, io)` once and marks it
  `routed`. **station-trouble.ts** owns what both stations hand on:
  `stuckToLead(station, stuckOf)` is their `onStuck` — one mail per trouble in
  the same words, under a request id built from the subject's key, the
  trouble's kind, lane and start, so a retried hand-off mails once — and
  `stationFailed`, `stationTroubleOf` and `stationTroubleHeadline` are the
  outcome, the find and the row's words. A station gives only its name, what
  it does to its source and where (`posted` · `GitHub`), and how its subject is named and inspected; the lead's
  `mailTrouble` (lib/lead.ts) delivers it queued, tagged `station-trouble`. A hand-off that throws is warned about and tried again next pass.
  The ladder keeps retrying a routed step at its widest wait, so a cause
  that goes away still clears it. A tick that has hung for more than
  `HUNG_PASS_MS` (10 minutes, the loop host's pass deadline) is let go: the
  next tick runs a whole pass instead of waiting on it. The let-go pass stops
  at its next step, and a refresh it finishes late never replaces facts read
  after it began. The first let-go of a hang goes to `onStuck(null, {kind:
  "pass"})`. Later let-goes are only warned about until a pass finishes.

  **Effects verify themselves.** At the end of every pass each uncertain
  effect (a report whose settlement or follow-up was cut off, a manual write
  whose answer was lost) is checked on its subject's ladder through the
  station's `verify(subject, {id, effect}, io, neverRan)` → `absent · unknown`. The
  hook settles a claim it finds landed itself. Otherwise the store frees an
  `absent` report to be read again (its settled assignment then acknowledges
  it), or retracts an `absent` write so its lane may run again. It keeps an
  `unknown` one as `effect` trouble, naming the failure that began it, and
  checks again on the ladder. A claim the hook can never check throws
  `CannotRetry` and is handed on at once. With no hook every check is
  `unknown`: the store never guesses that a write reached its source.
  `neverRan()` answers true when no session on the roster carries the
  claim's report or assignment and the subject's stamp is still the
  assignment's: a hook calls it only for claims that start a worker (Fixers and Reviewers:
  worker reports, never a GitHub post or a handoff to Workers, whose sessions
  leave the roster). A claim Tend cannot settle is settled by hand:
  `settleEffect(key, lane, {outcome: never-ran · ran, by, reason})` retracts
  or retries it (`never-ran`) or accepts it without running it again (`ran`),
  and warns who settled it and why. Every refusal it causes names the
  call `settleEffectCall` builds from the station's `settleCall` target, `reason` included, and the Settle press on the row, with the claim id
  and its age (`claimedAt`; a claim from an older file reads as from before
  Tend kept claim times). A report claim left `processing` or `committed`
  for over 30 minutes with no session holding it becomes `effect` trouble at
  once, so it reaches the lead instead of blocking the lane silently.
  `absent` means "read it again", so a station returns it only when running
  the same report's settlement twice is safe. A re-read report whose
  assignment already settled is refused at admission and only acknowledged.
  Any work a station's `afterSettle` does must read its source before it
  acts, so a second run finds the work done. Only the source asking to rest ends a pass early, and a failed
  read of the source still fails the tick, since no subject owns it.
  The store's `io` is the station's with its source's writes wrapped: every
  one stamps the act on its subject. A `Source` says how to read, build,
  key, stamp and ghost a subject; a `Pace` lets a priced source stretch the
  cadence.
- **tree.ts** — `forestOf(rows, {keyOf, parentOf})`, `flatten`, `countOf`:
  rows nested under the row they belong to, each placed once — a row whose
  parents lead round to itself is a root of its own with its cycle-mates
  under it, never dropped. The station puts its own isolation and orders on
  top (prs: a stack goes whole to its most urgent plate; backlog: a sub-issue
  nests only on its parent's plate).
- **mailbox.ts** — `mailboxOf<R>(path)`: the reports workers filed, each
  carrying a stable id beside its session and report. Backlog takes one at a
  time; Fixers peeks and acknowledges self-reviews only after settlement, so a
  failed GitHub head check leaves its report to retry. Public reviews still
  take once: a posted review must not be posted twice after a crash. Filing,
  taking and acknowledging serialize
  over the same disk page; a reload keeps unacknowledged work.
  It is replaced whole through a synced temporary file, never written in
  place. A mailbox torn to NUL bytes after its JSON reads as that JSON and
  is repaired; one that does not read is moved aside under a dated name, and
  the mailbox starts empty.

## What a lane may say about itself

- `ownsSessions` (default true) — a lane whose sessions belong to another
  station (Backlog's builders are Workers') remembers them and reads them off
  the roster, but the store never stops, reaps, retires or counts a quit of
  one, and Stop leaves them be. A session asked for through a request is
  remembered by its `handle` until the roster names its id.
- `isNotHandled(lane, {durable: true})` — the lane's work stands until a press
  or a worker undoes it (specced), never a stamp comparison; without
  `durable`, handled at this stamp (fixed at this head).

## The landing judgment

The switch says whether a lane starts, never what its worker may finish.
Every brief carries `lib/landing-judgment.ts` — one prompt for every lane
of both stations — and the worker decides whether its finished work lands
or holds for a person's eyes, filing `land` and one specific sentence
`why`. The judgment is the ruling's text verbatim — land by default; hold
when it reaches someone, is bigger than the ask, you disagree, the evidence
is thin, it is the first time, or a question is open — and each brief then
says in one line what landing and holding *is* for its lane: fix — push, or
commit without pushing and file `ready`; review and spec — posted or
commented as filed, or filed with `land: false` and held as a draft; build
— the pull request opened, or the branch pushed and `ready` filed. No brief
carries a name: it says "a person", and the person's own words ride under
`settings.me` where a sentence needs one. `settle` turns the report into an
outcome with a `landing`; the memory keeps it; the row says it; the ledger
records it for the retrospective (`lib/ledger.ts`:
`$XDG_STATE_HOME/tend/ledger/<station>.jsonl`, `readLedger(stations,
since)`). A line written twice, because a write landed but reported a
failure and was retried, reads back once.

## The handoff seam

`handoff(fromLane, toLane, subject)` answers which other lane's session a lane
goes on with when it has none of its own. The lib ships `fresh` (never — every
lane starts its own); prs keeps its rule as one function in its store — a PR's
conversation is woken by any lane on its side, author or reviewer, never the
other's. A handed-over session moves lanes (`started.from`).

`keepsConversations` makes a subject's conversations last as long as it does:
one the roster stops listing is remembered `offBoard` and restored on its next
wake, a stall or Stop calls `workers.abort` rather than `stop` (Stop records
the ask and returns without awaiting the abort; the row says stopping until
the roster shows the turn ended, and a press meanwhile stands pending behind
`isNotStopping`), and only
retirement lets one go. A start's `compactAfterIdleMs` compacts a conversation
woken after resting that long (`workers.compact`); a compaction the program
refuses leaves it as it was.

The watchdog times the current work, not the conversation's creation. The
roster may carry the daemon's `inputRevision`; newly admitted input resets
both timing budgets even when a poll missed the interval at rest. A resume
observed after rest also starts a new budget. Timing and revision changes are
saved so a station reload preserves the current deadline. Activity within
the same admission keeps the two-hour ceiling, and a report's remaining
output still belongs to that turn. A worker waiting for memory is spared the
silence limit but not the ceiling: past two hours it is reaped like any
other.

## What a station keeps for itself

The facts and how to read them (`facts.ts`, `PULLS_QUERY`, the Linear
adapter), the rules over those facts, the briefs, the situation table and the
page, and any press only its subject has — `post`, `setDraft`, `autoMerge`,
`update`. The Fixers and Reviewers stack tree is its `order` over `tree.ts`; its GitHub
budget is its `Pace`.
