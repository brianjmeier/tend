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
  five; `parent`; `text` is what a spec is written over), `Patch`, and
  `TicketSource { list · comment · update(id, patch) }`. `sources/linear.ts`
  fills it; the saved-filter query, comments in `text` and the full `update`
  mapping are the linear-source lane's.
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
- **page.ts** — rows on their own status plate, ordered as ruled (inside Now:
  In review first, then priority bands Urgent → None, then the longest
  unchanged first; elsewhere bands then age), a sub-issue nested under its
  parent only when both share a plate.

Tests: `cd examples && env -u CLAUDECODE bun test contexts/brian/contexts/backlog`.
