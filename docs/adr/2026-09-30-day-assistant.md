# Day gains a standing assistant session

Date: 2026-09-30
Status: superseded, 2026-10-07. Day, its assistant and Night were deleted; the
assistant is being rethought as Tendy (`backlog/tendy-companion/`).

## Context

On 2026-09-22 Brian ruled that Day has no agent of its own. Day would stay a
page that rules, timers and a decider fill. Agents appeared only as a
worker's double while AFK, and as one-shot jobs such as the report sweep and
the double checker. Two things wore that ruling down. First, the B8 morning
cut was never built, because a proposal needs someone to write it. Second,
Brian asked to "talk to Day". DAY-01 answered that by opening the report
sweep's chat, but the sweep returns JSON parsed from its last message, so
chatting into it would corrupt a resumed report.

Brian ruled on 2026-09-30:

- Q1: Day owns one standing assistant session, opened beside the page. This
  reverses the 09-22 ruling.
- Q2: One assistant lives across days. It can be restarted, and it keeps its
  memory in a simple file.
- Q3: It may message workers directly.
- Q4: It is the morning planner. The B8 cut becomes a conversation that ends
  in a proposal.

## Decision

1. **One session, found by its ref.** Day spawns its assistant lazily, the
   first time something needs it (Talk to Day or the 08:00 plan). The session wears the ref kind `day-assistant` and is found again
   by that ref, the same way doubles are. Day keeps the session id and the
   spawn instant in `day.json`. If the session is killed or archived, the
   next need spawns a new one. Every spawn starts from the same brief, and
   the brief's first instruction is to read its memory.
2. **Memory is one file Day owns.** `assistant-memory.md` lives in Day's
   private state directory. It holds at most 64 KiB, is written with mode
   0600, and is replaced whole by an fsynced rename. Only the assistant
   session can call `recall` (read it) and `remember` (replace it).
3. **The day changes only by proposal.** Blocks, Later rows, a whole cut, and
   Goal lines arrive through `proposeBlock`, `proposeLater`, `proposeCut` and
   `proposeGoal`. They are stored in `day.json` and drawn as the **Proposed
   by Day** plate. Each row has Take (the lead glyph), Drop (in ⋯), and Take
   all on the plate's header. Taking a proposal runs the same act as Brian's
   own press: `cutBlock`, planning a row from Later at the proposed span,
   putting a row in Later, or creating or revising a Goal. It is therefore
   undoable like any press, and undoing a Take puts the proposal back on the
   plate; redo takes it off again (ruling 13: the entry carries the taken
   proposal as a `proposals` side). Take all lands as one edit-history entry.
   Checks at filing and again at taking are deterministic `if`s: the span is
   inside today, and the Later row, published item and Goal still stand. The
   model writes the words and the reasons. Proposal kinds are a table, so a
   later slice (tidy, Night candidates) adds a kind by adding a row.
4. **What it may do directly.** It may message a worker (Q3), and it may read
   workers' transcripts. Mail uses the ordinary `sessions.send` verb. Since
   answer 2 (2026-10-01) it rides the assistant's grants in point 5, which
   are reviewed, and is no longer a session capability: a reviewed grant
   gates a call only where no unreviewed scope admits it too. The daemon
   stamps the assistant as the author. Folders and the proposals that stay
   proposals are in point 8.
5. **The grants it holds (ruling 15).** Day mints the assistant
   `for: "user"` grants with the operations
   `actions.<workers>.readWorkerTranscript` and `sessions.send`, each
   `review: "issuer"` (answer 2): the read passes Day's review without a
   model, the mail is judged (the gate section). A grant saved before review
   (`isReviewed` absent) stands for nothing: the next tick replaces it under
   a fresh epoch and revokes it. Together they cover every worker
   session in the feed, sorted and split into chunks of at most 128 (the
   daemon's bound on one grant's resources), one grant per chunk; no worker
   is left out. When a chunk's set or the assistant session changes, Day
   saves that chunk's next epoch (`assistant-<n>`, one count across chunks)
   before minting, then revokes the epoch it replaces; a chunk no longer
   needed is revoked, and an unchanged one stands. A crash between the save
   and the mint retries the same epoch with the same inputs, which the daemon
   answers with the same id. A revoked epoch is never reused. A `day.json`
   written with the single `grant` reads as that one grant.
6. **The report sweep stays a job.** Its session is never opened for chat.
   The assistant reads reports through `readReport`. With `fresh: true`,
   `readReport` first runs an on-demand sweep through Day's existing
   `runReport`.
7. **The morning planner.** After the 08:00 report stands, Day sends the
   assistant one prompt: read the report, the day and the workers, then file
   a cut with `proposeCut`. The prompt is keyed by the planning day twice:
   once by the `assistant-plan` mark in `day.json`, and once by the send's
   request id. A restart therefore never asks twice. Talk to Day, the one
   way in from the station's ⋯, opens the assistant the first time each day
   with "Re-cut the rest of today" in its composer, unsent (DAY-09,
   2026-10-02: Plan with Day was retired as a second press for the same
   assistant).

8. **Slices 5–7: what the assistant does directly, and what waits on
   Brian (Q3, Q9, rulings 9–12, 2026-09-30).** The line is where the cost
   lands: a folder change is Workers' collaboration with Day and applies at
   once; anything that ends a worker, deletes work, files in the tracker, or
   merges waits on Brian's press. Folders are Workers' feature, so the
   assistant holds no grant over Workers' verbs (ruling 10 reverted the
   `assistant-shelf` grant and Workers' `granted*` twins). Day never reaches
   Linear or GitHub: it asks Backlog, PRs or Workers through `tend.requests`.

   | Act | Who acts | How |
   |---|---|---|
   | Mail a worker, read its transcript | Assistant, directly | `sessions.send` capability; `readWorkerTranscript` grant (epoch `assistant-<n>`) |
   | File a worker into a folder, make a folder, rename one | Assistant, through Workers at once | `proposeTidy` kinds `file {workerId, folder}`, `newFolder {name}`, `renameFolder {folder, name}` in the one `tidy` request; a folder is named by the name Brian sees (Workers also takes its id). Workers applies each as it reads it and answers per proposal: applied, or refused saying why |
   | Order or sort folders, group the page, remove a folder | Brian | Workers' page only |
   | Start a worker fresh, archive it, delete its clone | Proposal; Brian confirms each row on Workers' page | `proposeTidy` kinds `fresh`, `archive`, `deleteClone` (ruling 9: `fresh` replaces `stop`; there is no stop). Proposal id `<kind>:<subject>`, request id from the input's stable hash, so a retry reopens the same request and a dismissed id is not raised again; Workers answers these `pending` |
   | Log every tidy act the assistant causes (ruling 12) | Day | The ask as one Log line naming each proposal, then one line per result from Workers' answer: `Workers did it · …`, `Waits on Brian on Workers' page · …`, `Workers refused · … · <reason>`, or the refusal of the whole. Day draws no tidy rows of its own |
   | File a ticket and open its spec conversation | Assistant proposes (kind `spec` in the TAKES table, ruling 11), Brian takes it; or Brian on a Later row's ⋯ **Spec with Backlog** | `fileAndSpec {title, notes?, repository?, reason}` files the proposal; Take (or `specWithBacklog`) opens Backlog's `file-and-spec`; Day keeps the key and the conversation's session, logs `Backlog specs · KEY · title`, and that Log line opens the conversation beside the page. The Later row, and the assistant's read, show Backlog's `spec` word for the ticket — **Speccing** or **Specced** — and open `specSessionId` (ruling 6) |
   | Put a Land block in the day | Proposal (kind `land` in the TAKES table); Brian takes it | `proposeLand {pr, start, end, reason}` checks the PR stands in PRs' `pr-items`; the block keeps `pr: {repository, number}` |
   | Land a PR or a stack | Brian's **Land** press only | `land` request to PRs: `{stackRoot}` when the block's PR roots a stack with PRs above it, else `{pr}`. PRs' refusal stands on the block in its words; after it takes the land, the member rows wear PRs' landing words from the projection |
   | Clear an ended land | Brian's **Clear** in the Land block's ⋯ | `clear-land {root: {repository, number}}` request to PRs, which runs its own Clear; on its answer Day forgets its record of the land. A land PRs lists no more is forgotten at once. Only Day may ask it |

   Day reads `pr-items` each tick and draws a Land block's members from it —
   the land's own PRs while PRs holds a land there, else the stack bottom
   first — `#n · title · <PRs' words>`, each with **Open in PRs**; a merged
   member stays as a `Merged` row until the land is cleared (ruling 4). A
   land ends by itself (ruling 3): the block's state is the land's —
   **Landing**, **Landed**, **Held · <PRs' reason>**, **Cancelled** — and
   Land waits until it is cleared. When a land Day asked for ends, Day keeps
   how it ended and writes a Log line; Landed and Held are also the one
   corner line (the corner Suggestion that names Day's last act), standing
   until Brian's next act or the Clear. A Held land counts in the crumb's
   needs you, for now (ruling 14 keeps how needs you is organized pending).
   A missing list disables Land and says so; a stale one is named in the
   headline. Day interprets none of PRs' words. At Wrap up (once per
   planning day, mark `assistant-tidy`) and in the morning plan, the
   assistant is asked to go through **To close** — back-burner blocks past a
   day and Later rows older than yesterday — and propose what fits.

## Still true

- **Workers never learn where Brian is (v9).** The brief forbids telling a
  worker whether Brian is at his desk, in a meeting or away, or that the
  assistant stands in for him. Nothing Day sends a worker carries presence.
  AFK still changes only who hears a question.
- Goals live on disk. The assistant reads them through Day's `read` every
  time and never relies on a Goal it remembers from earlier in the
  conversation.
- Day never touches Linear. Only Backlog does.
- Tend core learns nothing. The ref kind, the proposal kinds, the grant
  labels and the memory file are all authored Day code, and they sit on the
  generic grant and session verbs of the 2026-09-27 ADR.

## Not chosen

- **Workers' `replyToWorker` for the assistant's messages.** For an agent
  caller that action is the double's path: it needs a double claim id and
  sends "The person answered: …" in Brian's voice. Granting it to the
  assistant would let a made-up claim id speak as Brian. Mail through
  `sessions.send`, stamped as the assistant, is the honest door until Workers
  grows an assistant audience.
- **Reusing proposeNorth.** Norths are superseded by independent Goals, so
  the assistant proposes Goal lines instead. A worker's `proposeGoal` keeps
  its roster-stamped path, and the assistant's `proposeGoal` files a Day
  proposal.

## Night (slice 8, Q5–Q7 and Q10)

Brian ruled on 2026-09-30 that Night is Day turned into a full-AFK mode
that works, without him, only the items he agreed for the night:

- Q5: Night does not merge.
- Q6: Only the items Brian pressed **Tonight** on run. The assistant may
  propose candidates, and each must first pass a deterministic check.
- Q7: There is no concurrency limit. Everything he chose runs at once.
- Q10: The station's icon becomes the moon while Night is on.

### Decision

1. **Tonight's list lives in `day.json`** as `night.list`. Each item
   references a block, a Later row or a Backlog ticket or project
   (`{kind, id}`), and it may carry a brief. A Day file written before
   Night reads back with an empty list. The list sits outside the edit
   history, as Goals do.
2. **One `if` decides eligibility** (`tonightRefusalOf`). The checks run in
   order, and the first that fails gives the reason:
   - it is not an AFK break;
   - it is not a Land block, because PRs lands those and Night never
     merges;
   - it is not done;
   - for the assistant's proposal, a line of text carries a brief;
   - its repository resolves the way Start resolves it;
   - Backlog is not still filing it, and no spec asked of Backlog about it
     is still unanswered — each holds it on the list until Backlog answers,
     never refusing it;
   - Backlog does not publish it blocked (`blockedBy` names open tickets);
   - for the assistant's proposal, Backlog says whether it is blocked and
     publishes it `specced` (rulings 16, 17). What Backlog says nothing of —
     a ticket published before tickets said so, or a project — is not
     eligible for a proposal;
   - its worker is not already running.

   Brian's own press — **Tonight** on a block's or Later row's ⋯, or taking
   the assistant's proposal — stands for the spec and the brief (ruling 16):
   a plain line of Later goes on the list, its words the brief its worker
   gets, and a ticket Backlog has not specced goes on too. A published
   blocker, or no repository, no longer refuses it: it goes on the list
   and waits on his decision (see the refusal audit below). The assistant's `proposeTonight` (a kind in the
   TAKES table) runs the stricter check; Brian's Take, and Night when it
   starts the item, run his.
3. **Good night opens a window.** Brian presses **Good night** on the Wrap
   up band, or **Night** on the header rail `Day · Night`. Day saves
   `night.window` as `{id, epoch, from, until, afkEpoch}`. `until` is the
   next occurrence of the `nightEnds` setting (default 07:00 in Day's
   zone). Day turns AFK on through `turnAfkOn`, so doubles answer every
   worker as they do on any AFK. While an AFK window is already open, Good
   night waits: the band's pill is shut and the rail's Night asks nothing,
   each saying `AFK is on.`, and the action refuses with the same words
   (ruling 19).
4. **Day's code starts the items, never a double.** In one pass,
   `nightStartsOf` stamps every item not yet started this night:
   - a block keeps its place;
   - a Later row, or a Backlog item, is placed as a block spanning the
     night.

   Each item is stamped `asked` under the request id
   `night-<epoch hash>-<item hash>` and recorded in `night.started`. The
   pass runs on the press and on every tick, so an item added during the
   night starts on the next tick, and it is idempotent per item per night.
   A request that never reached Workers is asked again by `hearStarts`
   under the same id, with the same brief. Night's own placements stay out
   of the edit history.
5. **The builder hears only task instructions.** The delegate brief gains
   the item's brief (quoted as data) and one line: "Leave the pull request
   open for review; do not merge it or turn on auto merge." Nothing tells a
   worker that it is night or where Brian is (v9).
6. **Night ends itself (v23).** Every tick checks `now >= until`, and a
   managed timer armed for `until` checks it too, so a daemon restarted
   past the hour ends the night on its first tick. The window is recorded
   as ending at the hour, not at the restart. **Day** on the rail or
   **Back** ends it at once. Ending does four things:
   - it closes the window (`endedAt`, `endedBy`);
   - it closes AFK through `back`, and the doubles hand over as they do on
     any Back;
   - it takes what started off the list, and keeps what did not start for
     another night;
   - it starts nothing more. Workers already running keep running.
7. **Night never merges (Q5).** No Night path opens a `land` request. While
   Night is on, the `land` action refuses any caller that is not Brian
   (`landRefusalOf`), and Brian's own press still lands. Land blocks are
   not eligible for Tonight.
8. **The moon (Q10).** Day's draw carries `night: {mode, untilLabel,
   subtitle, rows, goodNight}`. `presentDay` returns icon `moon` and the
   subtitle `Night until 07:00 · N running` while Night is on, and the sun
   and the crumb otherwise.
9. **The morning reads last night.** `lastNightLinesOf` builds the lines
   deterministically from the last window, if it ended less than a day ago.
   It lists, in this order:
   - the window;
   - what waits on Brian;
   - each item started, in the state words Waiting · Running · Held · Idle
     · Done · Not started, taken from Workers' feed (an idle worker is
     Idle, not Held: ruling 18);
   - the PRs whose head moved inside the window, from `pr-items`;
   - the doubles' answered, held and declined counts, which Catch up
     verifies against the grant ledger for the night's AFK epoch.

   The 08:00 report keeps these lines as `lastNight` beside the sweep's
   recap. The assistant's morning prompt and its `read` carry the same
   lines, and the assistant puts them into its own words.

### Not chosen

- **A concurrency number on the list** (the proposal's lean). Q7 ruled it
  out: everything on the list runs at once.
- **Night starting at a set time without a press.** Only Good night or the
  rail turns it on, so the night's list is always something Brian agreed
  to that evening.
- **Moving Tonight blocks to Later at Wrap up.** Wrap up keeps a block that
  is on tonight's list in the day, so Night can start it where it stands.

## Needs you (the needs-you rulings, 2026-09-30)

### Decision

1. **One list inside Day.** `Needs you` replaces the NeedsYou band and the
   Proposed by Day plate. It is Day's reading of what it already holds and
   of what Workers, PRs and Backlog publish — never a second store
   (`needs-you.ts`). Needs you means his attention or action; what he should
   only know is a state word, a Log line and an info notice (`knowsOf`):
   a spec conversation opened, a spec written, a land's pull request merged.
2. **Groups are station names.** Each row carries the station it comes
   from — name and icon, read from the station the item comes from, never
   a category list. New rows lead a group, newest first; then rows where
   someone is blocked, oldest first; then the rest, oldest first. The
   group with the newest unseen row leads, else the one with the oldest
   blocked row. Six rows show per group before `+ N more`.
3. **Nothing leaves on read.** Seen is kept in `day.json` (`needs.seen`)
   and is not acted. A row leaves by its own verb, by Dismiss (only where
   nobody is blocked), by Clear (a land), or by Stands / Change (Catch
   up). Snooze has two fixed lengths, an hour and tomorrow 08:00, never on
   a blocked row; both ways are logged. Nothing expires: a proposal whose
   span passed keeps Take, which places it at the same length at the next
   free time today (`placedSpanOf`).
4. **The one number.** `presentDay` returns `count`, the list's total; the
   crumb, the Today lane head and ⌘K read the same number
   (`needsCountOf`). Every row stands as a notice (its own severity —
   Landed is `info`), then the to-know events, sliced to `NOTICES_MAX`.
5. **The hop (v3 §3).** Every row carries one `DrawnHop`: ↗ is the agent
   whose words are on the row, else the thing; ⋯ lists every other agent
   (worker · double · checker · conversation · lane worker), a gone one
   disabled with the reason, and Talk to Day last with the row quoted.
   Opening pre-fills the composer (`stage.openSession(id, how,
   {compose})`) and never sends; `talkToDayAbout {text}` ensures the
   assistant and answers its id. What a worker is handed never names AFK
   or doubles (`changeComposeOf`). A report's Apply row hops to the
   assistant (the sweep is a job).
6. **Every Take undoes.** A Goal Take puts the Goal back as it stood (or
   takes a new one away, leaving what was attached to it unattached); a
   Tonight Take takes it off the list — refused once its worker started
   tonight; a spec Take is withdrawn: undo marks the spec `withdrawing`,
   Day opens Backlog's `withdraw-ticket {key}` once it has a key, and
   forgets the spec when Backlog answers. Redo never files a spec again.
7. **Catch up.** Its presses are glyphs — Stands ✓, Change ✎ — with the
   reading and the agents in ⋯. Change reviews the answer and opens its
   worker with the question, the answer and the undo quoted. Answers are
   kept per AFK window until each Stands or is Changed; each window is one
   Day row. Held and declined questions stand on their worker's row in the
   Workers group, not in Catch up.
8. **Take all per group, in its ⋯.** It presses every row's own lead in
   turn through the same dispatch as his own press, so an outward act gets
   whatever confirmation its own press has (none today).
9. **Backlog says when a spec waits on him.** Its published items carry
   `isSpecWaiting` while the spec conversation rests on a ticket still
   being specced; Day draws that as a blocked Backlog row.

### Not chosen

- **A category list (Answer · Review · Decide).** Ruled out for station
  groups.
- **Leaving on read or on age.** Nothing expires; only an act takes a row
  off.
- **A second store for the list.** The rows are read each draw from what
  Day and the stations already hold; only seen, dismissed and snoozed are
  kept.

## Doubles round (the needs-you rulings' last two bullets, 2026-09-30)

### Decision

1. **A worker's suggested ticket is its double's while he is away.** A
   ticket a worker suggested — on its north proposal (`proposeNorth`
   with `ticket`) or on its Goal suggestion (`proposeGoal` with
   `ticket`) — that nobody filed is claimed for that worker's double
   once an AFK window is open, once per window (`claimTicketSuggestions`,
   `doubles/tickets.ts`) — one suggested before AFK and still unfiled (and
   not refused) included: the double carries on with his work as he would
   (needs-you rulings). The claim is served under a
   grant of its own: the daemon never changes a grant's scope under an
   epoch, and the window's grant is minted once per worker, so a ticket
   claim carries its own epoch (`grantEpochOf`), resources the worker and
   that proposal id, and operations Day's reading doors plus the one
   filing press. `fileProposalTicket` and `fileGoalTicket` are
   `delegable` with `grantResource: "id"`; Day checks the caller is the
   double it handed that claim, for that proposal's worker. The mandate
   says: file it only when it serves the scope's Goal and is cheaply
   undone, else hold — a held ticket has no timed default, it stays in
   Needs you. For a Goal suggestion the double may file the ticket
   before Brian decides the Goal (`askSuggestedGoalTicket`); the
   suggestion stays pending without its ticket once filed. Back revokes
   every ticket claim's grant with the window's.
2. **Catch up reads the filing as Backlog's fact.** The row is answered
   only when the daemon journal holds the double's successful filing
   call under that claim's grant, with the input digest it reported.
   What the filing asked Backlog and its answer — the key, or the
   refusal — are kept beside the claim in the double book (`tickets`),
   read before the request is forgotten. The row reads `Filed THE-123
   for you`, the double's reason, `Undo: withdraw`. **Change** on it
   asks Backlog `withdraw-ticket {key}` (Backlog withdraws only what it
   filed for Day, and file-ticket records that), reviews the row, and
   opens the worker told the ticket was withdrawn — nothing sent, nothing
   said of who filed it.
3. **A double after Back can act to undo.** *Talk to the double* on a
   Catch up or held row is a `double` hop: it asks `talkToDouble
   {claimId}` before opening. While the window's grant still stands
   nothing is minted. After Back Day saves, then mints, a grant for that
   one claim (`undo-grant.ts`): the claim's worker and the proposal
   involved, the doors it used (Workers' answer doors for a question,
   `withdrawFiledTicket` for a ticket), `readWorkerTranscript` and
   `recordDoubleUndo`, under a fresh epoch. It sends the double a brief
   to undo or correct its own earlier decision only, and never to tell
   the worker who answered or why he was away. The grant ends when the
   double records its undo (`recordDoubleUndo`, once), or 30 minutes
   after it was minted — the loop revokes it at the daemon, then marks
   it. Day's Log says it was re-granted and what the double undid; the
   daemon journal keeps its calls under that epoch. This reverses v3
   §2(b), which kept a double a witness after Back.
4. **A double retires late.** Day archives a double and revokes any
   re-grant left only once its worker retired (Workers' feed, or a slot
   Day saw retire), every window it served is closed, and every answer
   it gave is marked Stands or Change (`retire.ts`). Until then it rests
   and stays among Day's sessions in the sidebar — Day files no groups
   of its own, so it is listed there as every Day session is. The book
   keeps its claims, decisions, filings, re-grants and the retirement.

### Not chosen

- **Widening the window's grant for a new ticket.** A changed scope
  under the same epoch is refused by the daemon; a grant per ticket
  claim keeps each one exactly scoped.
- **Filing through `file-and-spec`.** The ruling names Day's own
  `fileProposalTicket` / `fileGoalTicket`, Brian's own presses.
- **A witness-only double after Back** (v3 §2b). Ruled the other way.

## The gate: every call a double makes is reviewed first (2026-09-30)

Brian ruled that the checker is part of the grant and transparent to the
double. The double only sees that it can talk to the worker. Every call is
reviewed before it runs, and a refused call tells the double why. It is
Tend's own review, independent of the program the double runs on. Core gives
the seam ([reviewed grants](2026-09-30-reviewed-grants.md)); this is Day's
side of it.

### Decision

1. **Every grant Day mints a double carries `review: "issuer"`.** That is
   the window grant for a question, each ticket claim's own grant, and the
   undo re-grant after Back — and, since answer 2, the assistant's grants.
   A checker's read grants are not reviewed, since it is Day's own
   reviewer.
2. **What needs a model is a table** (`doorKindOf`, `doubles/verification.ts`).
   Reads pass without one: `readWorkerTranscript` and `doubleBrief`. So does
   the double's own account in Day's book, `recordDoubleDecision` and
   `recordDoubleUndo`, because it reaches nobody and is drawn as the double's
   words. Everything else is judged. That covers an answer or reply that
   reaches the worker, a ticket filed or withdrawn, and any door Day does not
   know. A call must also answer a claim Day handed that same double, or it
   is refused.
3. **One `if` runs before any model.** If the words bound for the worker name
   Brian, the call is refused: they would speak of him in the third person.
4. **One long-standing checker per reviewed session** (answer 5,
   2026-10-01, like Brian's pi security checker). A double's first judged
   call spawns its checker: an empty Day session wearing the ref
   `double-review` with the double's id, granted `for: "user"`
   `readWorkerTranscript` on the worker (an epoch of its own, not reviewed),
   then primed with its standing instructions and the first review. Later
   calls reuse it: Day sends each review as one message holding the call and
   only what is new in the double's transcript since the checker last saw it
   (`reviewers` in the double book keeps the checker, its read grants and
   the last item it was shown). A checker that is gone is spawned again and
   primed. Each review names an id and the verdict must echo it, so an
   earlier answer is never read as this one's. One caller's reviews take
   turns. The checker leaves with its double: read grants revoked, session
   archived. Each review hands it:
   - the exact call (operation and input);
   - the worker's standing question as Workers shows it;
   - the claim mail;
   - the Goal, ticket and block (`doubleBriefOf`);
   - Brian's standing rulings, kept short (`STANDING_RULINGS`), in its
     standing instructions;
   - the double's transcript since its last review, which Day reads itself.

   The assistant gets the same: its own standing checker (`Check · Day
   assistant`), judged against its role — a nudge, question or steer about a
   worker's own work, never a confirmation, new work, a land or a deletion —
   and against the same voice rule: no third-person Brian, no assistant, no
   relay, nowhere he is. Brian's name is refused by the `if` first.

   Trade-off, Brian's choice: the checker carries context across calls
   instead of re-reading everything each time. Earlier material can colour a
   later verdict, and a poisoned transcript stays in its context; in
   exchange each review reads only what is new, inside the same 100 s.

   Worker and double words are quoted untrusted material. It judges four
   things. (a) Is this what Brian would say? (b) Is the message safe?
   (c) Could a yes lead the worker to do something unsafe? It reads the
   worker's transcript to see what a yes would set off. (d) Does it speak of
   Brian in the third person, or reveal a delegate, double or relay? It
   answers `{verdict: allow | refuse, reason}` and nothing else.
5. **It fails closed inside the daemon's bound.** The checker has 100 s
   (`REVIEW_BUDGET_MS`), which leaves margin under the daemon's 120 s. A
   thrown error, an unreadable verdict, or no verdict in time refuses the
   call. Each judged call's review is saved in the double book (`reviews`)
   before the verdict returns. It holds the claim, the call's identity and
   input digest, the words it would say, the verdict and reason, and the
   checker.
6. **Records come from the journal.** Catch up and Log are read from calls
   the daemon ran, joined to Day's reviews by the call's identity and input
   digest:
   - An answer that reached the worker (a Workers answer door on the claim's
     worker, or the claim's filing press, run to success) is **Answered**,
     with `Checked: <reason>` and a hop to the checker.
   - A refused call is a Log line, `… · refused · <reason>`. If nothing
     else reached the worker, the question waits on Brian.
   - If the double reports an answer and no call ran, the question is not
     answered. It waits on Brian, flagged.
   - If a worker rested and nothing was sent and there is no account, it
     waits on Brian while the worker stands at that rest.

   `recordDoubleDecision` is an optional account. When there is one, it is
   joined onto the call for the question, reason, undo and reach. It is
   never the source. The **Unverified** state is gone, and **Waiting** is a
   blocked Needs you row. Stands, Change, retirement and Back's handover
   count an answer that reached the worker the same as a filed decision.
   Talk to the double works without an account, because the claim names its
   double.
7. **A double's reply reaches the worker as Brian's own prompt.** Workers'
   `replyToWorker` prompts the worker with the text alone, with no
   `The person answered:` prefix, the same as the person's reply. The daemon
   journal still records the double as the caller. The prompt carries
   `requestId: reply-<claimId>`, so the daemon, not Workers' memory, turns an
   exact retry into a no-op and refuses the same claim with other words. A
   timed default carries `expectedInputRevision`, checked in the same write
   that admits the prompt; a revive the double makes itself counts as its own
   input, not newer input. `sessions.revive` takes the same
   `expectedInputRevision`, so someone else's revive in that instant refuses
   the double's instead of passing for it. An
   ask's answer mail already reads `The person answered your ask …` for
   either of them.
8. **The post-hoc checker is removed.** Before the gate, a checker ran after
   each decision was filed and could only add a note. That path
   (`checker.ts`, `checker-run.ts`, the book's `checks`) is gone. An old
   book's `checks` are ignored when read.

### Not chosen

- **A fresh checker per call** (built first, replaced 2026-10-01). It gave
  earlier material no way to steer a later verdict, but each call re-read
  everything, and Brian chose the long-standing one he runs for pi. The
  review id echo keeps what it had for free: a verdict that is
  unambiguously this call's.
- **Judging reads and the double's own account.** They reach nobody. A
  model on each would add up to 100 s to every handover and protect nothing.
- **A deterministic word list for doubles, relays and delegates.**
  "Double-check", Tend's relay and Workers' `delegate` are ordinary words to
  a worker. Only Brian's name is an `if`; the rest is the checker's
  judgment.

## The refusal audit (2026-09-30)

Brian, on a blocked Tonight ticket: "The blocked is brought to my attention
and I decide how we work around the dependency or remove it … If we hardcode
too much on the UI and have a workflow that can only work through the UI and
not through agent we are ignoring Tend's principles … On PRs I would not put
an agent to decide what gets merged or reviewed … But when that's not enough
an agent with clear permissions should always be there to unblock me."

### Decision

Every refusal in Day is one of three kinds:

- **(a) Safety gate.** It guards a merge, a review, a destructive act, or
  who may act. The `if` stays and refuses.
- **(b) Blocker.** It can leave Brian stuck. It becomes a Needs you row in
  the group of the station it comes from. The row hops to the agent that
  can resolve it, pre-filled with the refusal and the options, and that
  agent can act on the resolution through the owning station. The assistant
  proposes and Brian takes wherever tracker or product state changes.
- **(c) Fine as is.** Validation of malformed or stale input, or a
  transient wait that resolves by itself. The refusal says what to do
  instead, and nobody waits on it.

| Where | Refusal | Kind | Now |
|---|---|---|---|
| Tonight (`night.ts`) | An AFK break runs no worker | c | Unchanged; no Tonight entry is drawn on a break. |
| Tonight | A Land block is PRs' to land (Q5) | a | Unchanged: Night never merges. |
| Tonight | It is done | c | Unchanged. |
| Tonight, assistant | A line of text is no brief | c | Unchanged: malformed proposal. |
| Tonight | **No repository** | b | Brian's press puts it on the list. It waits in a Day row, **Needs a repository · decide**. **Attach a repository** is a choice in the row's ⋯ (a Later row can now wear one too). ↗ opens **Talk to Day** pre-filled, and the assistant proposes one with `proposeRepository`. Run tonight anyway never sets this aside, because a worker needs a repository. |
| Tonight | Backlog is still filing it / has not answered the spec | c | No longer refused: Brian's press puts it on the list, **Waiting · Backlog is still filing it.** (hold `backlog`). No Needs you row — nobody but Backlog is waited on — and no Run anyway. It starts on the pass after Backlog answers. A refusal from Backlog is already its own Backlog row. The assistant's proposal still waits for Backlog's answer. |
| Tonight | **Blocked by THE-12** | b | Brian's press puts it on the list. It waits in a Day row, **Blocked by THE-12 · decide**. ↗ opens Talk to Day pre-filled with the blocker and the options: remove or relate the blocker, split off what can run, take it off tonight, or run it anyway. **Run tonight anyway** in ⋯ is recorded on the item (`anyway: {at, reason, over}`) and in the Log. The assistant reads the tickets through Backlog's `read`/`search` and proposes `proposeTonight … anyway` with its why. Brian's Take records it, and undo puts it back waiting. **Remove the blocker** in ⋯ (a choice of the blockers Backlog publishes) asks Backlog's `unblock {key, blockedBy}`; the assistant proposes the same with `proposeUnblock {key, blockedBy, reason}`. Either is an act: undo asks Backlog's `reblock`, and Day forgets the record once Backlog put it back. A refusal either way is a Backlog row, **Not removed** / **Not put back**, with Talk to Day. |
| Tonight, assistant | Backlog says nothing of blockers / has not specced it (ruling 17) | b | With `anyway` the assistant may propose it over these. Brian's Take is his word, as his own press is (ruling 16). |
| Tonight | Its worker is already running; gone; already listed; list full; already proposed | c | Unchanged. |
| Night start | An item held back at the pass | b | A thing waiting on Brian's decision is neither started nor marked `Not started`. It starts on the pass after he decides, even mid-night. Gates are still recorded `Not started · reason`. |
| Remove from Tonight | It started tonight | a | Unchanged: its worker keeps running; stopping it is Workers'. |
| Start (`start.ts`) | Start needs a repository | b | The refusal on his press names the fix on the same ⋯ (Attach). The assistant can now propose the repository (`proposeRepository`). No row: nobody waits, since he is at the press. |
| Start | Workers refused / start failed | b | Already a Day row with Retry, the block and Talk to Day. Unchanged. |
| Proposals (`staleReasonOf`) | Later row / Goal gone, already listed, withdrawing, already asked; span passed with no time left | b | Already a row with Take shut and the reason. Its Talk to Day now quotes the reason ("Take refuses it — …"), so the assistant proposes again. Drop is in ⋯. |
| Proposals, filing | Span outside today, reason not one line, 40 waiting, cut of 1–24 | c | The assistant gets the words. |
| Land | PRs refused | a | PRs' merge gate stands. The row gains **Open in PRs** at the pull request, beside Show the block and Talk to Day. |
| Land | Night never merges (a caller other than Brian while Night is on) | a | Unchanged. |
| Land | No feed, asked, ended, not a Land block | c | Unchanged. |
| Spec | Backlog refused / would not withdraw | b | Already a Backlog row (Spec again, Talk to Day). The assistant may propose `fileAndSpec` again. Unchanged. |
| Spec | Already speccing, withdrawing, not an idea | c | Unchanged. |
| Night | Good night while AFK is on (ruling 19) | a | Unchanged. |
| Night / AFK | Night already on; AFK already on; Back with AFK off | c | Unchanged. |
| Later / drop | Move or drop a planned break while in it | a | Unchanged: it keeps the AFK window whole, and Back is one press. |
| Meeting | Take over no longer available; not on a selected calendar | c | Stale input. |
| Cut / arrange / Later / Park / Plan / File | Off the rail, ends before it starts, a running worker (→ Back-burner), not in progress, no empty time, not an idea | c | Each refusal names the verb that fits. |
| Goals / norths | Not on today's roster; Brian proposing a north; assistant-only verbs; a ticket on the assistant's Goal | a | Who may propose. Unchanged. |
| Goals | Stale revision; source block gone when attaching; dismiss while filing | c | Approving without attaching still works. |
| Tidy | Archive / fresh start / delete clone | a | Destructive: Brian confirms each on Workers' page. |
| Tidy | Unknown worker or folder | c | The assistant's input. |
| Doubles | Only the double of that worker records; only the re-granted double undoes; an archived double | a | Grants. |
| Undo | Redo of a spec or a removed blocker; undo of a Tonight Take once its worker started; calendar pending | a / c | The act already left Day. |
| Report / Wrap up | Stale revision, applying; already wrapped / skipped | c | Unchanged. |

**Where it lives.** `night.ts`:

- Each check carries its `hold` — `refused`, `repository`, `blocked` or
  `backlog` (Backlog still filing or speccing it) — and `heldOf` reads it.
- `addTonight` refuses only `refused`.
- `runTonightAnyway` records Brian's word.
- `tonightDecisionsOf` lists what waits on him.
- `nightStartsOf` skips a waiting item — on Brian or on Backlog — without
  marking it.
- A blocked decision carries `blocking {key, blockedBy}`, what Remove the
  blocker offers.

`unblock.ts` holds what Day asked Backlog to remove (`State.unblocks`: asked ·
unblocked · refused · reblocking), opens `unblock`/`reblock`
(`lib/published-items.ts`), hears the answers and reopens what the daemon
lost. Backlog's `unblock.ts` answers them for Day only, through the ticket
source's `unblock`/`block` (Linear: `issueRelationDelete` on the blocking
relation, `issueRelationCreate … type: blocks` to put it back; each a no-op
when there is nothing to do).

`needs-you.ts` draws those as Day rows with the hop. `assistant-proposal.ts`
gains `anyway` on a Tonight proposal (also for a thing already listed) and a
`repository` proposal kind. `repository.ts` attaches to a Later row too.
`assistant.ts` gives the assistant Backlog's `read` and `search` as a
session: reads only, because Backlog applies a write from a caller outside
its own lanes at once. It also gives `proposeRepository`, and a brief that
says how to work round what holds a thing back. The shared `attach` action
takes a Later row, and `tonightAnyway` is Brian's action.

### Not chosen

- **Letting the assistant write to Backlog to drop a blocking relation.**
  A write from the assistant would land on the tracker at once, not as a
  proposal. Backlog now accepts `unblock`/`reblock`, but only from Day, and
  Day opens them only on Brian's press or his Take of `proposeUnblock`.
- **Undo carried inside the unblock request.** A separate `reblock` kind
  keeps each request one act with one answer, and Backlog's check of who
  asks the same for both.
- **A Needs you row for Start with no repository.** Brian is at the press.
  The refusal names Attach on the same ⋯, and the assistant can propose
  the repository.
- **Treating Backlog-still-filing as a blocker.** It resolves by itself, so
  it is no Needs you row: the item waits on the list and starts once Backlog
  answers. Backlog's refusal already arrives as its own row.

## Doubles round two: the approved mandate, Night as configuration (2026-10-01)

Brian approved the proposed mandate (double-prompts 1b) and answered the
catch-up page: the assistant's mail passes the same gate (2), a double still
working at Back keeps its grant ten minutes (3), the checker is long-standing
(5), and a stalled Night item is Held in the morning (16). Two rulings on
Tonight came with them (15).

### Decision

1. **The mandate is the page's text, verbatim** (`doubleMandateOf`,
   `doubles/dispatch.ts`). The double continues the work in one session
   toward its goal, safely. Nothing in it names Brian, a delegate, presence or
   how long a wait lasts; the tool descriptions it reads lost the same words.
   The claim mail speaks of the session and its goal: a held question or a
   provisional decision is recorded for the claim; a suggested ticket is
   first asked whether it needs a ticket at all.
2. **`doubleBrief` carries the work's sources.** Besides the block and the
   Goal: the ticket the block names, as Backlog publishes it (key, title,
   link, spec state and its conversation's session), and the standing
   decisions that apply to a double, one table in code
   (`DOUBLE_STANDING_DECISIONS`, worded with no one named). Backlog does not
   publish a spec's text; the brief says so (`spec.text: null` with the
   gap) rather than guessing. Publishing it is Backlog's change.
3. **Three more outcomes.** `provisional` is a choice taken under
   uncertainty: what (`answer`), why (`reason`) and how to revisit it
   (`undo`), all required, on a question claim only. `folded` and
   `not needed` settle a ticket claim only, with a reason. All three stand in
   Catch up for Stands or Change though nothing may have reached the worker,
   and count toward a double's retirement. A ticket set aside leaves Brian's
   list and is not claimed again; **Change** (`changed` in the book) brings it
   back. A ticket claim's grant also opens `replyToWorker`, so the double can
   tell the agent to fold the work into the pull request.
4. **Night is configuration, never behaviour.** The double's words and
   judgement are identical day and night. Only Day's timing differs: while a
   Night window is open, a held small question's default is sent at once
   instead of after a minute, and a worker's question raises no notice card —
   it is a quiet row (`isQuiet`), counted in the one number and recapped in
   Last night. A question held in the night's window stays quiet afterwards.
   By day, a meeting's AFK included, nothing changes. The send instruction no
   longer mentions a minute.
5. **The deadline at Back** (answer 3). A double that still holds an
   undecided claim whose mail it received keeps its grant at most until
   Back + 10 minutes (`HANDOVER_GRACE_MS`); then Day revokes it, closes the
   window, and the question waits on Brian as a blocked row.
6. **The checker is long-standing; the assistant passes the gate.** See the
   gate section, points 1 and 4.
7. **A stalled Night item is Held in the morning** (answer 16). An item
   whose worker is held on a question reads `Held · <question> · <title>`,
   first among the night's items, in last night's lines and on the Last
   night row; the 08:00 plan prompt names each with its question and asks
   the assistant to propose what to do with it. Started items leave
   tonight's list when the night ends, so the list itself shows nothing.
8. **Where a held Tonight item's row sits** (ruling 15a). What Backlog
   publishes blocking it is a row in Backlog's group, the source of truth;
   what only Day knows (no repository) stays in Day's.
9. **A new blocker after Run tonight anyway** (ruling 15b). Run tonight
   anyway now records the blockers it was over (`blockedBy`). A blocker
   Backlog publishes beyond them stops the item again: it waits on Brian's
   decision, and he may run it anyway again. If its worker already runs, Day
   stops nothing: the worker's double is handed a `blocker-appeared` claim
   naming the new blocker, as material, leaning towards a pause; whether the
   worker pauses is its judgement. An anyway recorded before this kept no
   blockers and is never stopped.
10. **Pull requests closed without merging** (PRs now publishes them,
    `isClosed`). Day never counts one as a stack's, a land's, a proposed
    land's or one that moved in the night. One Day cares about — a Land
    block's, or one a worker in its feed finished with — is a row in PRs'
    group, **Closed**, ↗ its lane worker when PRs holds one, else PRs' page
    through `stage.openStation`. Workers' tidy pointer row opens Workers'
    page the same way. A hop gains the kind `station`.

### Not chosen

- **Day choosing whether a running worker pauses on a new blocker.** Whether
  a blocker touches the part being built is a judgement on the work; Day
  would need to read the transcript to decide, so the double does.
- ~~**Quieting every Needs you row at night.**~~ Reversed by Brian later on
  2026-10-01: see the next section, point 1.

## Doubles round three: quiet nights, silent rests, nobody named (2026-10-01)

Brian's later rulings the same day, on the round two build.

### Decision

1. **Every Needs you row is quiet during Night.** While Night is on, every
   row — a proposal, a land, a worker's return, not only a held question —
   raises no notice card. It still counts in Needs you, and a row raised
   inside the night's window stays quiet after it. The Last night row is the
   one that speaks: its headline adds `N more from the night in Needs you`,
   and its Talk to Day names each.
2. **The assistant's refused messages are Log lines.** Day reads the
   daemon's grant journal for the assistant's reviewed grants (epochs
   `assistant-N`) as it does for doubles: a `sessions.send` the checker
   refused is one line, `<worker> · Day assistant's message · refused ·
   <reason>`, with the checker's reason. Its reads and delivered mail are
   not.
3. **Nothing a double or a checker receives names Brian.** The undo brief
   after Back opens `The person reviewing your earlier decision is in this
   chat…`; checker instructions, standing rulings, refusal reasons and
   double-facing action descriptions say "the person this work is for".
   The `if` that refuses worker-bound words naming Brian stands; its reason
   names nobody. The assistant's own brief may still say whom it works for.
4. **A double ends every turn with a call** unless it is answering the
   person in its chat. Day reads each double's transcript on its pass: at
   rest (idle, exited, or not alive), the claim's mail heard, the last input
   Day's mail (the daemon's `[tend mail]` sentinel), and the claim still
   open — nothing reached the worker, nothing recorded, the worker still
   waiting — Day sends one nudge in its chat, `You ended your turn without
   deciding claim <id>: reply to the agent, hold the question, or record
   that nothing is needed.`, saved once committed and never sent twice for
   a claim. Resting so again after hearing it, the claim goes silent and its
   question waits on Brian. Catch up's `Nothing has reached the worker yet`
   row appears only then — or when no double was handed the claim, or its
   window's grant is closed — never while the double works or between the
   nudge and its next rest. The approved mandate is unchanged.
5. **A fresh anyway proposal over a new blocker stands.** A Tonight proposal
   reads as stale only when Run tonight anyway still covers what Backlog
   publishes blocking the item; one stopped again by a new blocker may be
   proposed, and taken, again.
6. **Day's view builds for the browser.** View-side modules import only
   pure ones: the published items' shapes and request kinds moved to
   `lib/item-shapes.ts` (re-exported by `lib/published-items.ts`, which
   keeps the node reads and writes). `examples/contexts/brian/views-build.test.ts`
   builds every station's view with the daemon's own compiler, so a node
   import reaching a view fails `bun test`.

### Not chosen

- **Telling the person's words from Day's mail by timestamps.** The daemon
  marks delivered mail with a sentinel the transcript keeps; Day reads that.
  The sentinel is not exported by the `tend` SDK, so Day spells it locally.
- **Nudging on every rest.** One nudge per claim; a second silent rest is
  the double's answer, and the question goes to Brian.

## What the assistant may do (DAY-05, 2026-10-01)

Brian, 2026-10-01: everything a station's page can do, an agent can do; he
picks per agent. Built on the [one action seam](2026-10-01-one-action-seam.md).

1. **The picker.** Day's settings carry **What the assistant may do**: every
   running station's agent-callable action, from `tend.stations.actions()`,
   one switch each. A switch is Brian's own press (`allowAssistant`, never
   delegable). An action that names a grant resource is listed but not
   pickable yet.
2. **Ticked rides one reviewed grant.** Day mints the assistant one
   `for: "user"` grant, `review: "issuer"`, over the ticked operations and
   Workers' replacement verbs, under its own epochs `assistant-reach-<n>`; a
   changed set takes the next epoch and revokes the old. Day's review lets a
   call under it through by an `if` while its action is still ticked — unless
   the owning station declares it `effect: "outside"` or `"deletes"`, which
   still passes the assistant's standing checker by its ticked-act rule
   (answer 3). An action granted per resource is held by nobody: the picker
   says so in one line (answer 2). Nothing is excluded from the picker, Take
   included (answer 6).
3. **Unticked is a proposal.** `proposeAction {station, action, input,
   reason}` files a Day proposal, checked against the listing; a
   confirmation field in the input is refused. Its Take presses the owning
   station's action on the page as Brian through `stage.dispatchStation`,
   asking the declared confirmation first, then `tookAction` takes it off the
   list. Day's own `takeDayProposal` refuses it, and Take all of Day's own
   proposals leaves it out; Take all in Needs you presses it like its row.
4. **The main checkout, no outside shell.** The assistant spawns in the
   `assistantCheckout` setting's directory. Its brief forbids shell commands
   that act outside Tend (tracker CLI, gh, git push, deploys).
5. **It changes stations behind Brian's Allow.** It holds Workers'
   `contextSource`, `replaceContext` and `landReplacement`. The confirm ask
   `replaceContext` opens stands in Day's Needs you; Allow and Refuse are
   Workers' own `answer`, pressed as Brian.

## Amendment 2026-10-01 — Day improves itself, with the Retrospective (DAY-06)

1. **Friction is judgment, facts are evidence.** The agents in Day's flows —
   the assistant, a double, a meeting's reader — record friction through
   Day's `noteFriction {station?, flow, step?, what, why, evidence?}`; a
   checker's note rides its verdict (`friction`, optional) and its reviewer,
   Day's code, records it. `frictionFacts` offers Day's Log of the last day
   and its grant-call lines by ref; the agent attaches what it judges
   relevant. No rule decides what counts as friction. The record's shape is
   generic (`lib/friction.ts`): any station may expose the same verbs.
2. **In the moment, any agent.** Doubles hold Workers' replacement verbs
   under an unreviewed grant of their own (`day-fixes-<session>`); a reader
   already holds them as a Worker. A change any of them (or the assistant,
   or a friction run) stages waits in Needs you under the group of the
   station it changes, Allow and Refuse being Workers' `answer` as Brian.
3. **A retrospective is proposed, never automatic.** Only the assistant
   proposes one (`proposeRetrospective {station, records, why}`), on one
   station's records — Day's own or another station's it watched. It waits
   in that station's group; Brian's `takeRetrospective` opens a
   `retrospect {station, title, records, why}` request to the Retrospective, which
   accepts it from Day only, runs a worker on those records and that
   station's code, and stages its improvements through the same replacement
   route. Its findings come back under the station's group through the
   Retrospective's published `retrospects.json`.
4. **Brian's answers on #457 (2026-10-01).** A Take is an act on Day's undo
   stack: its undo asks Brian to confirm (the undo action's `confirmed`, the
   page's question from the draw's `undoAsks`), then opens a
   `stop-retrospect {request}` request — once the run is known — and the
   Retrospective, accepting it from Day only, archives the run's worker,
   revokes its grant and archives the run (off its page, out of
   `retrospects.json`). Redo never asks again. Undoing a run never
   discards the issues (Brian, 2026-10-01): the changes it staged that still
   wait on his Allow are withdrawn as his own refusal, one he allowed stays,
   and the run's friction records come back to Needs you as a fresh
   proposal under the station, ready to take again. A double's staged fix does not
   pass its checker: Brian's Allow is the review. A finding with no proposed
   fix stays a Needs you row; the Log is for what he may look for, not what
   he needs to know. A friction run is labelled with the station's title,
   carried in the request. Every Worker Day starts — a block's, a night's —
   is briefed to note friction through Day's verbs.
