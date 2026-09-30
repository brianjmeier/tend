# Day gains a standing assistant session

Date: 2026-09-30
Status: accepted. Brian ruled Q1–Q4 on the Day assistant + Night proposal on
2026-09-30.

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
   first time something needs it (Talk to Day, Plan with Day, or the 08:00
   plan). The session wears the ref kind `day-assistant` and is found again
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
   undoable like any press. Take all lands as one edit-history entry.
   Checks at filing and again at taking are deterministic `if`s: the span is
   inside today, and the Later row, published item and Goal still stand. The
   model writes the words and the reasons. Proposal kinds are a table, so a
   later slice (tidy, Night candidates) adds a kind by adding a row.
4. **What it may do directly.** It may message a worker (Q3), and it may read
   workers' transcripts. Mail uses the ordinary `sessions.send` verb, granted
   to the assistant as a session capability. Day's `sessionCapabilities`
   declares it, and its resources are exactly the worker sessions in Workers'
   current feed. The daemon stamps the assistant as the author and recomputes
   the declaration at every call admission. Filing workers into folders
   under a grant (Q9) and the proposals that stay proposals are in point 8.
5. **The grant it holds.** For transcript reads, Day mints the assistant a
   `for: "user"` grant with the operation
   `actions.<workers>.readWorkerTranscript`. Its resources are every worker
   session in the feed, capped at the daemon's 128. The `workers` verb names
   how many were left out. When the set of workers or the assistant session
   changes, Day saves the next epoch (`assistant-<n>`) before minting, then
   revokes the old epoch. A crash between the save and the mint retries the
   same epoch with the same inputs, which the daemon answers with the same
   id. A revoked epoch is never reused.
6. **The report sweep stays a job.** Its session is never opened for chat.
   The assistant reads reports through `readReport`. With `fresh: true`,
   `readReport` first runs an on-demand sweep through Day's existing
   `runReport`.
7. **The morning planner.** After the 08:00 report stands, Day sends the
   assistant one prompt: read the report, the day and the workers, then file
   a cut with `proposeCut`. The prompt is keyed by the planning day twice:
   once by the `assistant-plan` mark in `day.json`, and once by the send's
   request id. A restart therefore never asks twice. Plan with Day in the
   station's ⋯ opens the assistant and asks it to re-cut the rest of today.

8. **Slices 5–7: what the assistant does directly, and what waits on
   Brian (Q3, Q9, 2026-09-30).** The line is where the cost lands: a change
   inside Tend's own shelf is direct and journalled; anything that ends a
   worker, deletes work, files in the tracker on Day's own initiative, or
   merges waits on Brian's press. Day never reaches Linear or GitHub: it asks
   Backlog or PRs through `tend.requests`.

   | Act | Who acts | How |
   |---|---|---|
   | Mail a worker, read its transcript | Assistant, directly | `sessions.send` capability; `readWorkerTranscript` grant (epoch `assistant-<n>`) |
   | File a worker into a folder, make, rename, order or sort folders, group the page | Assistant, directly | Second `for: "user"` grant, epoch `assistant-shelf-<n>`, resource `@action`, over Workers' `grantedFolders`, `grantedFileWorker`, `grantedNewFolder`, `renameFolder`, `groupWorkers`, `orderFolders`, `sortFolder`; each call in the daemon's journal |
   | Remove a folder | Brian | Workers' page only |
   | Stop a worker, archive it, delete its clone | Proposal; Brian confirms each row on Workers' page | `proposeTidy` → one `tidy` request to Workers; proposal id `<kind>:<worker>`, request id from the input's stable hash, so a retry reopens the same request and a dismissed id is not raised again. Day logs the ask and Workers' answer; it draws no tidy rows of its own |
   | File a ticket and open its spec conversation | Assistant asks Backlog (Brian's conversation asks for it); Brian on a Later row's ⋯ **Spec with Backlog** | `fileAndSpec` / `specWithBacklog` → Backlog's `file-and-spec`; Day keeps the key and the conversation's session, logs `Backlog specs · KEY · title`, and that Log line opens the conversation beside the page |
   | Put a Land block in the day | Proposal (kind `land` in the TAKES table); Brian takes it | `proposeLand {pr, start, end, reason}` checks the PR stands in PRs' `pr-items`; the block keeps `pr: {repository, number}` |
   | Land a PR or a stack | Brian's **Land** press only | `land` request to PRs: `{stackRoot}` when the block's PR roots a stack with PRs above it, else `{pr}`. PRs' refusal stands on the block in its words; after it takes the land, the member rows wear PRs' landing words from the projection |

   Day reads `pr-items` each tick and draws a Land block's members from it,
   the stack bottom first, `#n · title · <PRs' words>`, each with **Open in
   PRs**. A missing list disables Land and says so; a stale one is named in
   the headline. Day interprets none of PRs' words. At Wrap up (once per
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
   - it is named by a ticket or project, or it carries a brief;
   - its repository resolves the way Start resolves it;
   - Backlog is not still filing it;
   - no spec asked of Backlog about it is still unanswered;
   - its worker is not already running.

   The same check runs on Brian's **Tonight** press (a block's or Later
   row's ⋯), when the assistant files `proposeTonight` (a new kind in the
   TAKES table), when Brian takes that proposal, and again when Night starts
   the item.
3. **Good night opens a window.** Brian presses **Good night** on the Wrap
   up band, or **Night** on the header rail `Day · Night`. Day saves
   `night.window` as `{id, epoch, from, until, afkEpoch}`. `until` is the
   next occurrence of the `nightEnds` setting (default 07:00 in Day's
   zone). Day turns AFK on through `turnAfkOn`, so doubles answer every
   worker as they do on any AFK. If AFK is already on, that window is kept.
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
   - each item started, in the state words Waiting · Running · Held · Done
     · Not started, taken from Workers' feed;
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
