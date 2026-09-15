# Backlog

One store over one ticket source, on [`lib/lanes`](../../lib/lanes/README.md).
Linear is the memory of the ticket — its status, priority, text and comments;
Tend remembers what Linear cannot: the spec session, whether the ticket is
specced, a drafted spec, the builder Workers was asked for, a mute, a press.

```
sources/contract ← memory ← rules ← lanes ← view ← store ← context
                                            page (view types + lib/lanes/tree)
```

- **sources/contract.ts** — `Ticket` (`status` is one fine word: `triage ·
  backlog · prioritized · inProgress · inReview · done`; `priority` Linear's
  five; `parent`; `cycle` a number; `comments` oldest first; `text` is what a
  spec is written over — title, body and the comments), `Patch`, `Draft`,
  the saved `Filter` (clauses OR-ed, each an AND of assignee · cycle · status
  · project; `DEFAULT_FILTER` is mine or the current cycle, open either way),
  `Facets`, and `TicketSource { list(filter) · read · search · facets ·
  comment → id · create → id · update(id, patch) }`.
- **sources/linear.ts** — Linear as the source, over the `linear` CLI.
  `linear-filter.ts` turns the saved filter into Linear's filter object
  (`and: [team, or: [and: facets…]]`); statuses are the team's own state ids,
  read once an hour with the cycles, members and projects (`facets()`), and
  every read remembers each ticket's UUID so a write is one request. The
  decoder refuses a state type it has no word for; a blocker already closed
  blocks nothing; `search` covers every state (a duplicate is usually Done).
  Not Linear's to hold: a mute, `specced`, refs, asks, the band-then-age order.
  Dropped on purpose: estimates, labels, sub-issue sort order, Triage-vs-Backlog
  as anything but `later`. Fixtures under `sources/fixtures` are recorded from
  THE and sanitized; `BACKLOG_SMOKE=1` runs the adapter read-only against THE,
  `BACKLOG_SMOKE=write` verifies the mutations once on tickets it makes and
  cancels.
- **memory.ts** — `Spec` (the draft), `Report = spec · done · nothing · failed
  · unclear` (a question for Brian goes through `lib/asks`, never a report),
  lanes `spec · start · cleanup`, switches `speccing · starting`.
- **rules.ts** — the stamp is `sha256(text)` (never import from a view
  bundle). Specced is presence in `handled.spec`: a Spec press or a builder's
  `unclear` takes it away; a new comment says `changed since spec` and nothing
  more. `hasNoBuilder` refuses a second builder while one stands, press or not.
- **lanes.ts** — Spec picks any listed, unmuted, unspecced ticket; it asks
  before starting under ask (`wants to spec` · Go) and runs in auto for a
  ticket Start would take under auto — the first place the Backlog writes to
  the source unasked. Start requires Now, mine, unblocked and specced (a press
  bypasses specced; a press on a Next or Later ticket writes `inProgress`
  first) and asks Workers for a frontline builder with the ticket's ref; the
  builder is Workers' — remembered under `sessions.start` by its request
  handle until the roster names it, never stopped, reaped or retired here.
  A parent with open sub-issues is startable like any ticket. `settle` posts
  a spec under auto and drafts it under ask; `unclear` un-specs, forgets the
  builder and carries the questions to the spec session, which the next tick
  wakes under its mode. The briefs are placeholders the verbs-and-briefs lane
  replaces.
- **store.ts** — `handoff: fresh` (every lane its own session — the one seam
  to try continuity at); presses `spec · start · go · answer · post · discard
  · stop · notNow · unmute · update · adopt · setSwitch`. `update` writes the
  patch, amends the row and quickens.
- **view.ts** — `Row` and the situation table; state words capitalized where
  they stand as a state (`No spec` · `Speccing` · `Spec drafted` · `Specced`
  · `Changed since spec` · `Back to spec` · `Wants to spec` · `Wants to
  build` · `Building` · `In review` · `Blocked by` · `Failed twice` · `Not
  now`). `PLATE_OF_STATUS` files a status onto `now · next · later`.
- **asks.ts** — the ticket adapter for `lib/asks` (docs/asks.md):
  `ticketAdapter(post)` posts a session's question on the ticket as a comment
  in its name; `answerFrom` / `ticketAnswers` read the next comment as the
  answer, for the store to settle with `settleAndDeliver` on every read;
  `askOnTicket` is the row's `Asks you`, `waitOnTicket` the crew strip's
  `Asked on THE-1`; `withAsks` folds the open ask to Brian into
  `memory.question`, so `hasNoOpenQuestion` and the `Asks you · …` situation
  read the record. `Ticket.comments?: {id, body, at}[]` is the contract's seam
  for it (the linear-source lane fills it). The mount — `askActions` on
  `context.ts`, `ticketAnswers` on the read, `withAsks` in the store's build —
  is the verbs-and-briefs lane's.
- **page.ts** — rows on their own status plate, ordered as ruled (inside Now:
  In review first, then priority bands Urgent → None, then the longest
  unchanged first; elsewhere bands then age), a sub-issue nested under its
  parent only when both share a plate.

Tests: `cd examples && env -u CLAUDECODE bun test contexts/brian/contexts/backlog`.
