# Backlog

One store over one ticket source, on [`lib/lanes`](../../lib/lanes/README.md).
Linear is the memory of the ticket — its status, priority, text and comments;
Tend remembers what Linear cannot: the spec session, whether the ticket is
specced, a proposal held for Post, the builder Workers was asked for, the
worker's own word on whether its work landed or held and why, a mute, a press.

```
sources/contract ← memory ← rules ← briefs ← lanes ← view ← store ← actions ← station
                                                     page (view types + lib/lanes/tree)
                            settings · report · filters · builders · asks · io · draw · action-inputs beside
```

- **sources/contract.ts** — `Ticket` (`status` is one fine word: `triage ·
  backlog · prioritized · inProgress · inReview · done`; `priority` Linear's
  five; `parent`; `cycle` a number; `comments` oldest first; `text` is what a
  spec is written over — title, body and the comments), `Patch`, `Draft`,
  the saved `Filter` (clauses OR-ed, each an AND of assignee · cycle · status
  · project; `DEFAULT_FILTER` is mine or the current cycle, open either way),
  `Facets`, and `TicketSource { list(filter) · read · search · facets ·
  index · comment → id · create → id · update(id, patch) }`. A `read` of a
  ticket the source does not have throws `TicketNotFound`.
- **sources/linear.ts** — Linear as the source, over the `linear` CLI.
  `linear-filter.ts` turns the saved filter into Linear's filter object
  (`and: [team, or: [and: facets…]]`); statuses are the team's own state ids,
  read once an hour with the cycles, members and projects (`facets()`), and
  every read remembers each ticket's UUID so a write is one request. The
  decoder refuses a state type it has no word for; a blocker already closed
  blocks nothing; `search` covers every state (a duplicate is usually Done).
  A ticket in Linear's trash reads `isGone`; one purged from it, `Entity not
  found`, throws `TicketNotFound`.
  `index()` is every open ticket, and every one closed in the last thirty
  days, with its project, whatever the filter — read at most each five
  minutes and published in `items.json` beside the items, so PRs and
  Workers file a ticket key under its project. Each published ticket item
  names, as `prs`, the pull request numbers its builders reported (its `pr`
  refs), so PRs files a PR on a bare branch under its builder's ticket.
  `linear api` exits 1 when Linear answers with `errors`, printing that
  answer on stdout (a missing issue: `Entity not found: Issue`, code
  `INPUT_ERROR`, `data: null`; `issue-not-found.json` is the live answer), so
  the source reads that answer as Linear's refusal; a missing ticket is told
  by its message, since `INPUT_ERROR` covers any bad input.
  Not Linear's to hold: a mute, `specced`, refs, asks, the band-then-age order.
  Dropped on purpose: estimates, labels, sub-issue sort order, Triage-vs-Backlog
  as anything but `later`. Fixtures under `sources/fixtures` are recorded from
  THE and sanitized; `BACKLOG_SMOKE=1` runs the adapter read-only against THE,
  `BACKLOG_SMOKE=write` verifies the mutations once on tickets it makes and
  cancels.
- **memory.ts** — `Spec` (the body with the worker's `land` and `why`: the
  posted Spec card reads the comment), `Proposal = spec · comment · create ·
  update` (each with its `why`, + `by`, the lane whose session proposed) —
  the one write waiting for Brian on the desk, `Report = spec{body, land,
  why} · done{summary, pr?, why} · ready{summary, branch, why} · nothing ·
  failed · unclear` (a question for Brian goes through `lib/asks`, never a
  report; `done` is a build landed, `ready` one held — the branch pushed,
  the PR not opened), lanes `spec · spec-review · start · cleanup`, switches `speccing ·
  starting` (`off · on`). `backlog.json` is version 5 and carries the rules
  ledger (`engine`). A file without one was written by an older Tend: it is
  refused, and the board shows the sentence that says to stop its workers in
  that build and rename the file away. An older build refuses a version 5 file
  rather than forgetting uncertain effects.
- **settings.ts** — `BACKLOG_*` with defaults: `me`, capacity, the state
  path (`backlog/backlog.json`), the builders' branch prefix and repository,
  the team, `BACKLOG_PRODUCT_CHANNEL`, and `followUpQueue` (below).
- **follow-up-queue.ts** — follow-ups collect on one ticket and build
  together. Backlog keeps exactly one open collecting ticket, "Follow-ups
  batch <n>", Brian's, labelled `follow-up-batch`, in
  `backlog.follow-up-queue.json` beside `backlog.json` (it survives a reload).
  The first one opens when the first follow-up arrives.
  - Collect: each pass, every listed follow-up (`[Follow-up from` title or
    `follow-up` label; `batching.ts` routes it `collect`) that is opened and
    not started, has no proposal waiting and holds no "Decisions for Brian"
    is appended to the collecting ticket's description (its id, title, ask
    and Done when) and closed as its Duplicate with a comment naming it.
    Keyed by ticket id, so collecting it again does nothing. A pass collects
    at most `cap`, so the first passes fold the open backlog a ticket's worth
    at a time, oldest ticket number first. A follow-up
    filed through file-and-spec to build is filed instead, and collected.
  - Triggers (`followUpQueue`; `BACKLOG_FOLLOW_UPS_START_AT`, default 10;
    `BACKLOG_FOLLOW_UPS_QUIET_HOURS`, default 24; `BACKLOG_FOLLOW_UPS_CAP`,
    default 30): the ticket starts once it holds `startAt`, or holds any and
    none was added for `quietHours`. It never holds more than `cap`; when it
    is full the next follow-up opens the next collecting ticket.
  - Start: the ticket joins the current cycle and is started like a press
    of Start, without asking: `batching.ts` gives a collecting ticket the
    `queue` shape, the batch path (one Worker, one PR), briefed with one
    commit per follow-up, to stop near 1,200 changed lines, and to skip a
    follow-up that needs a product decision. Its `done` report names
    `skipped` ("THE-1: why") and `left`.
  - Done: once the collecting ticket is Done, its follow-ups are marked
    Done, but a skipped one reopens with a "Decisions for Brian" comment and
    stays its own ticket, and a left one reopens and joins the next
    collecting ticket.
  - The page shows the collecting ticket, its count and age, the follow-ups
    collected per day and how many came from a batch's own review.
- **briefs.ts** — what a spec worker and a builder are told (on a ticket of a
  project, `projectPeerGuidance` from `lib/projects` too: its peers, how to
  tell one, a ticket note, the R16 fence): the verbs by
  name, ask before assuming (`sessions_ask` for the person, which puts the
  question on the worker's own board · `ask` to the ticket · the product
  channel, posted through the worker's own Slack tool behind its per-message
  permission and recorded as `to: {slack}`), the landing judgment
  (`lib/landing-judgment.ts`) and what landing and holding is for the lane —
  a spec commented on the ticket or held as a draft with `land: false`; a
  build's pull request opened, or its branch pushed and `ready` filed until
  `Open the pull request.` — `hold: <why>` on any write on the way, the
  branch, `unclear` when the scope is not pinned, `done` when
  the PR is open, the report as the
  completion boundary. No brief carries a
  name: it says "a person". The brief is the station's turn; Brian's own
  words on a Spec or Start press are not in it — the spec worker hears them
  after the brief as his own turn (relayed with their recall), and a
  builder's delegation carries them beside the brief (`instruction`) for
  Workers to say the same way. Words somebody else left (a builder's
  `unclear` questions) still ride at the brief's end.
- **report.ts** — `reportInput` and `reportOf`: `spec{body, land, why} ·
  done{summary, pr?, why} · ready{summary, branch, why} · nothing{reason} ·
  failed{reason} · unclear{questions}`; a missing field is refused by name.
  The station finds the report's assignment from the calling session; a
  session with no current assignment is refused. `spec` reports belong to Spec, while
  `done`, `ready` and `unclear` belong to Start; both lanes accept `nothing`
  and `failed`. Filing and settlement enforce the same boundary.
- **rules.ts** — the stamp is `sha256(text)` (never import from a view
  bundle). Specced is the spec route's standing in the ledger (`factsOf` in
  policy.ts): nothing owed and nothing assigned there. Before the route has
  run, a ticket whose last Tend comment carries the spec marker is specced
  unless a re-spec is asked. A Spec press or a builder's `unclear` reopens the
  route, so the spec is owed again; a new comment says `changed since spec` and nothing
  more — but not the spec's own comment: the source appends every comment to
  the text, so a spec landed or posted is handled at the stamp of the text it
  makes (`stampWithComment`), and a read older than Tend's own act
  (`isCaughtUp`) says nothing about change. Found live on alpha.31: the first
  landed spec read `Changed since spec` at once. `hasNoBuilder` refuses a
  second builder while one stands, press or not. The memory keeps no spec
  body: `postedSpecOf` first matches the comment id returned by the source,
  then the comment whose stamp the landed or handled spec names. A later comment or edit still
  says `Changed since spec`; it does not reopen Spec or Start.
- **policy.ts** — the same named lane checks drive scheduling, Start refusal,
  row `whyNot` and the read-only `explain` action. Spec and Start use durable
  ticket routes, not text stamps. Only an explicit Spec, a builder's
  `unclear` or a failed builder on a ticket that builds once specced reopens
  work; `unclear` reopens both Spec and Start, keeping earlier receipts
  and allowing a second builder once the new spec lands; the failed builder
  reopens Start (the accounting's `redo`), so a builder is owed again until
  the lane gives up at that text. Manual Start may
  override a completed ticket. Cleanup remains an identity-only lifecycle
  lane, never an engine obligation.
- **loop.ts / spec review** — a spec the worker files is not settled at once
  unless the ticket is simple (`isSimpleTicket`: a sub-issue, or a Linear
  `estimate` of at most `SIMPLE_ESTIMATE`, 2; an unestimated top-level ticket is
  reviewed). Otherwise it is kept as a `SpecReview` and the
  `spec-review` lane (on the Speccing switch) runs a fresh reviewer per round
  on `lib/revision-loop`; `changes` owe the spec worker a revision with the
  findings in its brief (a new spec worker when it is gone), three rounds at
  most, then the spec lands with its open findings under `Open findings`. The
  brief's escape hatch says to ask the person with `sessions_ask` when a finding
  would change scope or design drastically. Rows say `spec review · round k of 3`; the desk
  lists open findings and each open question with its options.
- **lanes.ts** — Spec picks any listed, unmuted, unspecced ticket while its
  switch is on, or pressed. Start requires Now, mine, unblocked and specced
  (a press bypasses specced; a press on a Next or Later ticket writes
  `inProgress` first) and asks Workers for a frontline builder with the
  ticket's ref; the builder is Workers' — remembered under `sessions.start`
  by its request handle until the roster names it, never stopped, reaped or
  retired here. A parent with open sub-issues is startable like any ticket.
  **The switch says whether a lane starts, never what its worker may
  finish**: every brief carries the landing judgment
  (`lib/landing-judgment.ts`), and `settle` reads no switch — a spec the
  worker lands goes onto the ticket, one it holds waits as a draft for Post;
  a build `done` is landed with its pull request, one `ready` is held (the
  branch pushed, the PR not opened) and stands as started until **Open**
  tells the builder `Open the pull request.` and it files `done`; `unclear`
  un-specs, forgets the builder and carries the questions to the spec
  session, which the next tick wakes while speccing is on; after it specs
  again, Start may delegate a second builder. Every landing
  and hold goes to the ledger (`lib/ledger.ts`, `ledger/backlog.jsonl`).
  A report the station cannot take — one its lane may not file, or a spec
  review for a spec Tend no longer holds — is no question for Brian: it
  settles as a station failure (`error.category: "station"`, not
  retryable), so the lane gives up at that text and the store's `onStuck`
  hands the trouble to the Backlog lead.
- **store.ts** — `handoff: fresh` (every lane its own session — the one seam
  to try continuity at); presses `spec · start · open · answer · post ·
  discard · stop · notNow · unmute · update · create · propose · adopt ·
  setSwitch`. `update` writes the patch, amends the row and quickens; `open`
  tells the builder that held its branch to open the pull request; `propose`
  files a session's held write as the ticket's one waiting proposal; `post` applies it
  through a `kind → apply` table (a spec's assignment and uncertain-effect
  claim are persisted before the external comment; the returned comment ID
  and handled memory are then credited together). Each spec comment carries
  an effect-specific hidden source marker; the desk shows only its authored
  spec text. Each pass reads that marker and the comment's native ID
  before completing a lost-response claim, or checks In progress on the
  source before confirming Start. A match settles it without writing again;
  when the source shows nothing, the claim is freed so the write happens once more.
  `keep` credits today's spec without an external write.
  `discard` drops a waiting proposal — either way a spec session of ours hears what became
  of it. The read folds the open asks in (`withAsks`). A ticket the filter
  no longer lists but that holds a build intent, an owed spec or a session
  is read on its own each refresh: done, trashed or moved out of the team
  reads gone; a read that fails keeps the ticket as last read; three
  `TicketNotFound` reads in a row (`NOT_FOUND_READS`) read gone. The store's `io` is
  the only one anyone writes through (the station builds one store, eagerly):
  `comment` and `update` are wrapped once with the lib's `acting`, so every
  write to a ticket — a lane's, a verb's, the asks' adapter's — stamps the
  act and quickens the next read, and `isCaughtUp` (first in Spec and Start)
  holds the lanes off the ticket until a read that began after it — which the
  tick makes at once (`afterAct: "read"`, Linear prices nothing), so a spec
  posted and the builder asked for are one tick. A press of Start stands
  `Pending start · the source has not caught up` only until the read it
  quickened.
  `onStuck` mails the Backlog lead once per stuck trouble, tagged
  `station-trouble` and queued: the ticket, its lane, what failed, whether
  retrying can fix it, and the `inspectTicket` call that opens the worker's
  transcript. Its request id names the ticket, the trouble's kind, lane and
  start (`station-trouble-THE-1-report-spec-<since>`), so a retried hand-off
  mails once; a hung pass mails `station-trouble-pass-<since>` once.
- **actions.ts** — the agents' verbs as pure functions over `{store, io,
  caller}`, no Tend import: `read` (the ticket with comments, children,
  blockers, and what Tend remembers), `search`, `comment`, `create`, `split`,
  `update(id, patch)`. A write lands at once; a session of one of our own
  lanes may `hold` one (its one-sentence why), and it waits on the caller's
  ticket as its proposal; Brian, PRs' babysitter and a Workers session on
  the ticket have no ticket of ours to hold on and write straight through.
- **filters.ts** — the ticket scope in its own file beside the memories
  (`backlog.filters.json`): the clauses `io.tickets.list` reads, so the lanes
  keep acting on the scope Brian chose with no page open. The page's
  `filters` dispatch is its only writer; the filter library owns the saved
  default and Reset. Also the page's clause shape ↔ the contract's, and the
  source's facets as the filter's choices.
- **filter-adapter.ts** — the page's adapter to kit's filter library: the
  four facets, their choices and words; the library's store holds the page's
  filter, and the page dispatches its clauses as the scope.
- **builders.ts** — how a builder is asked of Workers: a `delegate` request
  in Workers' inbox (`lib/delegate-requests`) carrying the brief, Brian's own
  words for the builder when he gave any (`instruction`), the ticket
  ref with the Backlog's desk as its target, and a clone of the repository's
  default branch — a workspace's `branch` is the remote branch it is cloned
  from, and the ticket branch (`<prefix>/<ticket>`) does not exist until the
  builder creates it, as the brief tells it to; the spec worker's clone is
  the same. (Found live on alpha.31: the first Spec press failed with
  `Remote branch brian/the-4853 not found`.) The session
  stands by the request's handle until Workers launches it and its roster
  names the session; Workers' `done` rests it and gives it the `#PR` ref;
  a dismissed builder is forgotten; a refusal or a failed launch is the
  builder's `failed` report, filed once.
- **project-desk-model.ts** · **project-desk.tsx** — the project desk, staged
  at `project:<id>` (`projectDeskOf` / `projectOfDesk` in `lib/projects`), the
  desk a session's project chip and every sidebar project row open (Workers'
  and PRs' through `projectDeskTarget`, on the Backlog station their draw
  names). The
  `projectDesk` action reads the project's open tickets, with only the
  fields the desk shows, asking the source by the project's id (two projects
  of one name stay apart), the sessions
  `sessions.peers` lists for the project ref, the open pull requests the
  PRs station last published (`prs.rows.json`, `lib/published-prs`) under
  the project, as PRs files each row (`prsUnder`), with when PRs read GitHub,
  and the newest page (20) of
  `sessions.mailAmong`; `projectThread` reads the page before a cursor, and
  `projectClosed` the closed tickets, asked only once the person unfolds
  them. The station holds each project's open and closed lists for five
  minutes, by its injected clock, shared by every desk open on it
  (`desk-tickets.ts`), so a desk reading every 30 seconds asks the source at
  most once in five minutes. A read names `tickets: "cached" | "fresh"`:
  the desk's Read again asks `fresh`, honoured only when the person asks
  (an agent's read, the lead's too, is served cached; the station decides
  from the verified caller), and a ticket Backlog creates or
  updates through its source drops every held list. An
  agent granted them reads only a project whose ref it carries, as
  `sessions.peers` would let it, or the project it leads.
  These reads are the lead's; the desk itself reads none of them. The desk
  is the lead's desk alone, full width: its conversation and its board,
  through the shell's `Conversation`. The lead is the one the station names
  in its draw (`leads`, project id to session id), else the one Brian's
  words just opened; with none, a composer whose words go through
  `projectLead`. Nothing polls for the lead, so a brief gap in a station
  list never unmounts its chat. A search press opens Backlog's filters on
  the project. Nothing on the desk starts, wakes or proposes work.
- **project-status.ts** — the lead's status page. Each pass, for every
  project whose lead stands on Backlog, `projectStatusOf` reads the
  project's open tickets (the held list), its peers (the read `tendLeads`
  just made), the PRs Pull Requests published, the PR leases and the
  project's write feed (`lib/pr-leases`, `lib/lease-paths`), and the
  questions sessions asked Brian about each ticket. `statusPageOf` draws
  one row per ticket (title and state, each PR with its state, lease holder
  and open gates, each Worker with a `data-board-session` link and its
  state, the open questions), and above them what needs Brian now and what
  moved lately, each naming the session to switch into.
  `createStatusPages` keeps it as the page `status` on the lead's board
  `project`, drawn by Backlog: a pass whose page reads as the board already
  holds it writes nothing, and a changed one replaces it where Brian left
  it. No timer redraws it. A tend without boards draws none.
- **project-lead.ts** — the project lead (spec §5, R13/R14/R16). One per
  project at most: a Backlog session wearing the project ref like any member
  and the role `{kind: "project-lead", id: <project id>, target: <the
  project desk>}` and the shared `leads` ref beside it (`projectLeadRefsOf` in
  `lib/projects`), so station leads and other project leads find it. It is a
  peer: `sessions.peers` lists it, its mail is in the thread, and it reads
  peers' transcripts by the shared ref. The role keeps every stamp off it
  (`isLeadRef`), names it as the desk's lead, and leaves it out of the
  project's live peers and work rows. Each pass `tendLeads` follows each
  project's live peers (standing, unarchived, not the lead, the conversation
  running, waiting, compacting or idle) against what the last pass saw,
  kept in `backlog.project-lives.json` so a restart reads the same: on a
  project's first live peer with no lead standing, on Backlog or on any
  station its peers show it on, it spawns one `resting`
  (core records it resting and never starts its program); on its last
  live peer going it rests an
  idle lead of its own, and a busy one once it stands idle; a lead moved to
  another station is that station's to rest. No pass revives, prompts or
  mails a lead, and an archived one is not replaced until the next first
  live peer. A pass answers each project's lead it saw, on Backlog or
  among its peers; the station holds it (`leadsHeld`) until it no longer
  stands, so a pass that misses it keeps naming it. The person's `projectLead` (access `user`, his alone) says his
  words as his own turn, reviving a resting lead or opening one when none
  (a pass and his words take turns per project, so they never open two)
  stands. Its grants (`projectLeadGrants`) are `projectDesk`,
  `projectThread`, `projectClosed` and its own session's card and mail. The
  lead watches: its brief says the `status` page is the station's, its own
  notes go on a page of its own, it never messages, steers, wakes or starts
  a Worker, writes no PR handling into project files, and carries the R16
  fence: no ticket started, ranked or owed, Brian deciding what is worked on.
- **ticket-note.ts** — words for a ticket the sender does not hold, a
  durable `ticket-note` request (`{ticket, from, body}`) Backlog settles by
  one table, no model involved. Who it is from is the request's verified
  author, never its input: an agent's own callsign (one Backlog cannot name
  is refused, pointing at the `ticketNote` action), another station's id,
  or the caller Backlog's own action verified. A comment already carrying the note's
  marker settles `commented`. A holder is a peer of the ticket's `ticket`
  ref with a conversation, not the sender; a session with no conversation (a
  terminal) holds nothing. Each pass reads every holder's mailbox
  (`sessions.messages`) for the note's `requestId`. Every working holder
  without the note hears it as a steer, once Linear has answered that no
  comment carries the marker: a pass Linear cannot be read on leaves the note
  pending, so a comment whose receipt was lost is never mailed too. A holder
  that already has the note is never mailed again. The note settles `mailed`
  with every holder that was handed it (`to`, a list, archived ones
  included) only once every live holder's program was handed it (`spoken`).
  Until then the request stays pending. The action answers `sent` with the
  holders whose mailboxes took the steer in this call (`to`): the note is in
  them and not yet heard. The live holders it still waits for are named
  beside them (`for`). When none took it, it answers `held` with the live
  holders that have not heard it (`for`). A holder that rests, idles,
  waits or compacts between turns is mailed when it next runs on its own;
  mail to a session that is not running would start a turn, so nothing is
  sent early and nothing is woken, and Linear is not read while live
  holders keep it and nobody is to be mailed. The steer is sent `when: "running"`: a holder whose turn ended
  after Backlog last looked refuses it (`turn-not-running`) with nothing
  written. A holder whose program cannot be steered refuses it too
  (`running-needs-steer`): it could take the note only by a turn of its own,
  so the note counts it as holding nothing and is weighed again without it,
  becoming the comment when no other holder can take it. Mail committed while a holder runs can wait for its next turn; a
  holder archived with it unspoken holds it no longer, and with no live
  holder left and none that heard it, the note is
  the comment below. Otherwise it is a comment on the ticket signed with
  the sender's callsign and the project the sender wears (found among the
  peers of each project ref, which point at Backlog), settled `commented`.
  The source tells a ticket it does not have (`TicketNotFound`) from a read
  that failed: a ticket that does not exist has no comment to carry the note,
  so a running holder is mailed at once, and with no holder the note is
  refused with the source's reason; a read that failed leaves the note pending
  for the next pass, held or not. Nothing
  is started. A peers read refused as out of reach (`ref-out-of-reach`) means
  nobody Backlog may see holds it; any other failure, like a failed write,
  leaves the request pending for the next pass. Agents send one through the `ticketNote`
  action (`access: "all"`, granted to every lane, Worker and spec
  conversation), which opens the request in Backlog's own name with an id
  hashed from the caller, ticket and words, settles it at once when it can
  (a comment, or holders that all heard it), and forgets it once settled; the marker and the send's `requestId` keep a repeat from saying it twice.
  A call and a pass that reach the same note share one take of it
  (`createNoteTaker`), and a holder mailed in the sender's call is not
  mailed again by a later pass: Tend names a station's send by the station
  and its `requestId`, whichever way its code ran.
  Who each note was sent to and who heard it is kept in Backlog's own
  `backlog.note-hearings.json` (`note-hearings.ts`): a holder recorded as
  having heard it, or sent it and no longer finding it in a mailbox that
  trims heard mail, has heard it. A note held for holders waits on each
  one's turn (`sessions.await` until `running`) and is sent as that turn
  starts, still `when: "running"`; the pass only re-arms the wait. A note
  whose sender is deleted (`session-not-found`) is held for live holders
  like any other; when it becomes a comment it is signed `— through Tend`. When a note becomes a
  comment, Backlog first takes it back (`sessions.withdrawMail`) from the
  mailbox of every archived holder that never heard it, and then tells
  a standing sender by a `when: "running"` steer; a sender not running is
  not told.
- **station.ts** — the declaration to Tend: one store built once from
  `io.ts`'s Io, Brian's presses (`spec · start · open · post · keep ·
  discard · stop · notNow · unmute · setSwitch · filters · saveFilters ·
  resetFilters · refresh`), and every agent's verbs — `read · explain ·
  search · comment · create · split · update · report`, all `access: "all"`, since
  the builder is a Workers session and the daemon lists a verb to an agent
  of another station only at `all` — with `ask` and `answer` mounted from
  `lib/asks` with the ticket adapter. Every pass and every action runs
  `within` its own activation (`lib/lane-session.ts`), so the Io reads that
  run's `tend` and `ctx` — its sessions and its signal — for everything it
  awaits or starts, never another run's; there is no shared latest one.
  Each pass reads the source only for tickets holding one uncertain claim, and
  resolves it from the evidence found. The station's lead is here too.
- **conversation.ts** — spec conversations, and how each is held for the
  shared retirement (`lib/session-retirement.ts`): every pass archives a stopped
  spec conversation whose ticket is specced, done or gone, or that has not
  moved for three days, and a dead builder whose PR merged or closed, whose
  start was refused, or that has not moved for three days. The Backlog lead
  and project leads never leave this way; a builder whose clone holds work
  GitHub lacks stays, with one line on the Backlog lead's **Unsaved work**
  board.
- **station-lead.ts** — the Backlog lead, the shared `lib/lead` configured:
  one conversation named `Backlog lead`, wearing `{kind: "backlog-lead"}`
  and the shared `leads` ref, spawned by `lead` (or `resetLead`) or by the
  first station-trouble mail, in Backlog's shared checkout of the workspace
  repository. It diagnoses and never presses: its grants are `read ·
  explain · search · inspectTicket` and its watches (`state` of a ticket's
  row, `listed`), so station mail can never act for Brian; it tells him the
  press it would make. It is a station lead and stands apart from the
  project leads in `project-lead.ts`. `lead-ref.ts` keeps its name and ref
  apart, so the view can name it without importing `tend`.
- **io.ts** — the store's Io from Tend's seams: a managed `linear` runner on
  the Mac (one source per activation's `tend`, a comment on an asked ticket
  answering the ask on every read), `createProfileWorkers(profile,
  {namespace: "backlog"})` for the spec sessions with `findOrCreateSession`
  and the continuation helpers, the roster (our own spec sessions and the
  builders off Workers'), a `mailbox` of reports by session id, the ledger.
  The spec session is spawned wearing the ref its lane hands over —
  `{kind: "ticket", id, url}` with this desk as `target` — so the sidebar
  nests it under the row and an ask that names no `about` is about the
  ticket.
- **draw.ts** — `backlogDrawOf`: the store as `presentation.ts`'s
  `BacklogDrawLike`; its rows carry the refs the ticket keeps and the
  builder's session wears, each once, the open ask to Brian and a wait on
  another party.
- **action-inputs.ts** — what each press and verb takes, as the wire
  declares it.
- **view.ts** — `Row` and the situation table; state words capitalized where
  they stand as a state (`No spec` · `Speccing` · `Spec ready · held: …` ·
  `Specced · …` · `Changed since spec` · `Back to spec` · `Build ready ·
  held: …` · `Built · #N · …` · `Building` · `In review` · `Blocked by` ·
  `Failed 4 times` · `Not now` · `station trouble · <what failed> · with
  the Backlog lead`); station trouble (any stuck trouble but a worker's give-up)
  is an overlay: the row stays the one the table picks — its press, state
  and tone — and only its headline says the trouble, so Stop, Retry spec and
  every decision of Brian's stand, and a built or in-review ticket is offered
  no Start. A lane the station gave up on is no `Failed N times`: only a
  worker's give-up needs Brian; `held:` is lowercase after the state word,
  and the reason after a landing rides the row until the ticket's text
  changes. `PLATE_OF_STATUS` files a status onto `now · next · later`.
  `drawnRowOf(subject, me, now, ledger)` is the row with the desk's facts off the
  ticket itself — its `project` the `{id, name}` the source names, `body`,
  `cycle`, the posted `spec` — the one projection
  the store's `rows()` draws and the tests' board builds, so the two cannot
  drift; `whyNot` reads the same under either switch, since a press runs the
  lane past it.
- **asks.ts** — the ticket adapter for `lib/asks` (docs/asks.md):
  `ticketAdapter(post)` posts a session's question on the ticket as a comment
  in its name; `answerFrom` / `ticketAnswers` read the next comment as the
  answer, for the store to settle with `settleAndDeliver` on every read;
  `waitOnTicket` is the crew strip's `Asked on THE-1`; `withAsks` folds the
  open questions on the board of the session bound to a ticket's spec lane
  (its props' `asks`) into `memory.question` (replacing whatever the station filed: only the board's questions count) and the subject's `asked`, so
  `hasNoOpenQuestion`, the `Asks you · …` situation and the desk's list of
  questions with each option's consequence read the board; the Answer press
  opens that session. Any open question holds Start (waiting or not); Workers'
  rows and `isAsking` count only the questions a Worker waits on. `Ticket.comments?: {id, body, at}[]` is the contract's seam
  for it. A question for the reporter goes onto the ticket at once whatever
  the lane's mode: its answer is read as the next comment after it.
- **page.ts** — rows on their own status plate, each plate filed as a
  `lib/inbox` inbox: what needs Brian (`needs`, `broken`), then what runs,
  then the rest, a ticket ready to Start first among those; then `PLATE_ORDER`
  from view-presentation.ts
  (inside Now: In review first, then priority bands Urgent → None, then
  the longest unchanged first; elsewhere bands then age). Inside a plate and
  its attention, tickets of one project share a cell in the projects' order,
  headed at two or more (`lib/projects`): a started ticket files by the
  project ref its builder wears, else by the project its ticket names. A sub-issue nests under its parent only when both
  share a plate, and the tree files by its most urgent member.
  `inboxOfPage` is every plate's trees as one inbox, plates in order, for the
  sidebar. `PLATE_OF_STATUS` lives here, not in
  view.ts: the page is safe in a view bundle and view.ts (through rules.ts)
  reaches node.

The view (`tend.view.tsx` → `region.tsx`, with `line.tsx` · `verbs.tsx` ·
`marks.tsx` · `sorting.ts` · `desk.tsx` beside it), over `presentation.ts`'s
`BacklogDrawLike` — the store's `Row` with the desk's facts (`body`,
`cycle`, the posted `spec`) plus what the daemon's draw adds (`refs` the
builder's session wears, the open `ask` to Brian, a `wait` on another
party), the two switches, the
sources, the filter (`current` clauses, `isDefault`, `choices`, `listed`,
`cost`), the read's age:

- **presentation.ts** — what the shell reads: the dot from `row.state`
  (view.ts's situation table names it: `needs` only for an ask to Brian, a
  proposal, a draft or a failure that gave up — never a wait on another
  session), the sidebar's rows (`backlogNavigationOf`: only what needs Brian
  or runs, `target: {desk: id}`, a sub-issue that does nested under its
  nearest shown parent; two shown tickets of one project stand under a
  `project:<id>` row whose target is `filters?project=<name>`, the filters
  ⌘K opened on the project facet),
  ⌘K's records with the row's verb and the one `Filter…` row, the subtitle
  (`Linear · THE · 48 listed · 19 no spec · spec ask · start off · read 12m
  ago`), the menu (Spec lane · Start lane · Refresh), `filterChipsOf` (the
  clauses as chips with `or` between them, folded past four to `+N`, `✓
  default` / `edited`, `947 listed · slow`), `leadWordOf` (`Open PR` on an
  In review row with a PR), `RAIL` (each lane's label, word and glyph, for
  the page's rails and ⌘K's Page rows).
- **priority.ts** — `bandOfDrop` (the band of the row above the insertion
  point, the top band at index 0, the row's own band and an empty plate →
  null) and `stepOf`, shared by a drop and ⌘↑ ⌘↓.
- **command-center.ts** — the page's own mode, opened by `/`: Needs you
  (while non-empty) · Builds once specced · This ticket (the highlighted
  row's verbs) · Page (the lanes' modes, Refresh, the folds) · Jump to.
  Filtering is the library's mode, on ⌘K and the Filters press.
- **region.tsx** — the page: Now · Next · Later · Not now (the last two
  folded with `specced N · no spec M` inline), column headers on every open
  plate, the rails SPEC · START (`setSwitch {name, mode}`), the chips
  readout, Refresh; the keys — ↑↓ rove, ↵ / ⌘↵ open, 1 2 3 file, 0 mutes or
  unmutes, ⌘↑ ⌘↓ step — no bare letters; the carry, whose drop is
  `sorting.ts`'s; a project's name over a headed cell, whose rows leave the
  Project column blank; the Backlog lead's slot above the plates; and `Desk`, the filters ⌘K on `filters` (on the
  project facet for `filters?project=<name>`), else the ticket's.
- **line.tsx** — one 40px line per ticket (`grip · dot · priority glyph ·
  id↗ · title #PR · project · status · age · lead · ⋯` — the title the one
  growing column with the #PR chip inside its cell so every row's grid is
  the headers', the status fixed to its widest phrase with the whole text in
  its tooltip), sub-issues indented inside the title cell under a root
  wearing `N inside`; the phone draws two-line rows.
- **marks.tsx** — the marks a row wears: the amber dot's halo on a row that
  needs Brian, the priority glyph as one SVG as Linear draws it (Urgent an
  amber square with a bang, the one priority with colour, High / Medium /
  Low three grey bars with three, two and one filled, None three empty), the
  #PR chip.
- **verbs.tsx** — the row's verbs and how they are pressed: `leadOf` (the
  press as the verb it dispatches), `hoverVerbsOf` (Spec · Spec stands ·
  Start · Discard · Not now / Unmute · Stop), the ⋯ menu, `VerbPress` (the
  press under its own control key, the words riding a Spec or Start as the
  instruction), `dispatchOn`, and the hands that open a PR's desk, a url or
  the clipboard.
- **sorting.ts** — sorting is a write: `writesOfDrop` — a drop into another
  plate is `update(id, {status})` (`notNow` into Not now, the band too when
  one was landed in), inside a plate the band (`update(id, {priority})`) —
  and `intentOf`, the ghost saying `Medium → Urgent · stays in Now`.
- **desk.tsx** — the desk of one ticket: crumb · `Now · 1 of 4` · the state
  word with its dot · #PR · Open beside · ⋯; title · facts · the Next card
  (the dot in its eyebrow, an amber border only when Brian is needed,
  `AskAnswer` on an ask, the drafted proposal with Post / Discard) ·
  Sub-issues (Split) · Spec (the posted spec) · Ticket · the spec
  conversation with the crew strip in its head (`spec` inline, `builder`
  beside through `stage.openSession`, `reviewer` the PR's desk beside through
  `stage.openDesk`), or the composer whose verb is Spec or Start. Spec
  stands, under ⋯ on a row changed since its spec and on the desk's Spec
  card, is Brian's word that the change is no change to the spec: the
  ticket is handled at today's text, the write a Post makes — no worker, no
  comment (`store.actions.keep`).
- **testing/** — the world the view tests speak (`world.ts`) and its way onto
  the page (`board.ts`: `drawOf` · `seen` · `page`).

Tests: `cd examples && env -u CLAUDECODE bun test stations/brian/stations/backlog`.
