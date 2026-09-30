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
   the declaration at every call admission. Later slices may add filing
   workers into folders under a grant (Q9). Stopping, archiving and deleting
   clones stay proposals.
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
