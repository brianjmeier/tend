# Turns the person did not type: one "who said this" marker

Brian, 2026-10-14: "For the messages agent we should also generalize to
[tend board comments] and maybe other things that 'look like messages' —
scout for them." This follows `design.md` (mail between sessions).

## Inventory

Classes: **(a)** not Brian's words → a folded row on the agent's side, sender
named. **(b)** Brian's words with Tend context appended → his bubble, the
context as a chip. **(c)** Brian's own words → unchanged.

### Tend core (daemon, renderer)

| What | Where | How it reaches the program | Before | Class | Now |
|---|---|---|---|---|---|
| Mail (`[tend mail]`) | `apps/daemon/src/sessions/mail-delivery.ts` `mailDeliveryMessage`; `conversation-host.ts` `deliverMail` | prompt, framed | folded row (0521a3c0b) | a | unchanged look, now `said` letters with `from` + `mail` stamp |
| Board comments (`[tend board comments]`) | `apps/daemon/src/sessions/board-comments.ts:131` `commentBatchMessage`, `:162` `commentReplyMessage`; sent as mail from the user (`:331`, `:369`) | mail | `Message from you [tend board comments] 2 comments on board "review"…` | a | `› ⌂ 3 comments on Roles page <first comment>`; opened: each comment's place (element words or shape) as a chip that opens the Desk's board on that shape/element, then its words. A reply: `Reply on <board>` |
| Continue (after a manual stop) | `conversation-host.ts` `CONTINUE_INSTRUCTION` (`configure` continue) | prompt | the person's bubble "Continue the interrupted work." | a (Tend, on his press) | `Message from Tend` |
| Usage-limit handoff | `packages/tend/src/handoff.ts:141,143,148` (`HANDOFF_REQUEST`, `HANDOFF_FROM_SOURCE`+handoff, `HANDOFF_ACKNOWLEDGEMENT`) via `conversation-host.ts` `replyTo` | prompt (target gets the carried envelope, stripped on echo) | person's bubble | a | `Message from Tend` |
| Failed prompt replayed after a limit | `handoff.ts:158` `promptTarget`; `conversation-host.ts` held-for-agent replay | prompt | person's bubble | c (his words again; a station's prompt keeps its earlier record) | unchanged |
| Gate refusal words (`PERMISSION_DENIED…`) | `apps/daemon/src/permissions/gated-asks.ts:36` `tell` → `conversation-host.ts` `gateAsk` | was `deliverMail` with unframed text | person's bubble | a | `Message from Tend` (now `speakInto(…, BY_TEND)`) |
| Station repair brief ("Fix <station>") | `apps/daemon/src/stations/station-repair.ts` | spawn prompt via user verbs | person's bubble | a (Tend, on his press) | `Message from Tend` (new `userVerbs().spawnBriefedByTend`) |
| Probe prompt "Reply with one word." | `conversation-host.ts` `PROBE_PROMPT` | throwaway probe child | never shown | — | unchanged |
| `[tend board]` delta | `packages/renderer/src/boards/board-delta.ts` (appended by the composer) | the person's prompt | chip (board summary) via `SentTurn` | b | unchanged — already a chip |
| `[tend selection]` | `packages/renderer/src/sheet/selection-block.ts` | the person's prompt | chip `selection · N lines` | b | unchanged — already a chip |
| `[tend attachments]` | `packages/protocol/src/conversation-pages.ts` `withAttachmentManifest` (program adapters) | the person's prompt | paperclip chips | b | unchanged — already chips |

### Brian's stations (`examples/stations/brian`, unchanged by this work)

Two routes decide the look: `sessions.send` is mail (row, sender = station or
session); `sessions.prompt`/spawn `prompt` is now judged by `recall` — with
the person's recall it is his turn (c), with `recall: null` it is the
station's (a). `lib/lane-session.ts:28` `continueSession` prompts a running
session with `recall: null` and mails an idle one, so the same station text
now reads as the station's either way.

| # | Site | Verb | Speaks for | Class | Now |
|---|---|---|---|---|---|
| 1 | `stations/workers/worker-interaction.ts:55` `replyToWorker` (New worker, Lead relays `(via Lead Worker)`) | prompt, recall = typed text | the person | c | his bubble (Lead relays keep "(via Lead Worker)" in his voice, as `lead.ts:72` promises) |
| 2 | `stations/workers/station.ts:524` → `lib/asks-actions.ts:139` ask answers | send, tag `ask-answer` | the person's answer | a (mail) | `Message from you` |
| 3 | `stations/workers/station.ts:591` moved-in | send | station | a | row |
| 4 | `lib/worker-launch.ts:440` delegated goal (`delegate`, launch requests, Backlog builders) | spawn prompt | station / another session | a | `Message from workers` |
| 5 | `replacement/carried-replacement.ts:79` | spawn prompt | station | a | row |
| 6 | `workflows/workflow-tasks.ts:64,123`, `workflow-launch.ts:190` | spawn prompt | station (orchestrator's goal) | a | row |
| 7 | `workflows/workflow-stays.ts:55`, `workflow-launch.ts:129,203`, `workflow-actions.ts:269`, `workflow-tasks.ts:103` | send | station / another session's handoff | a | row |
| 8 | `stations/workers/monitors/monitor-runner.ts:199,228,240` (`[monitor name]`) | send | station | a | row |
| 9 | `lib/supervisor-mail.ts:178,368`; `stations/workers/database.ts:282` | send | station | a | row |
| 10 | `stations/safety/reviewer.ts:44,50` (`Check <id>`) | prompt (recall null) / spawn | station | a | `Message from safety` |
| 11 | `stations/prs/lanes.ts:62` → `lib/lanes/lane.ts:93` briefs (`Fix PR #…`, `Review PR #…`) | spawn / continueSession | station, embedding `@me says:` | a | `Message from prs` |
| 12 | `stations/prs/store.ts:776` guided pick | spawn prompt | station carrying out his pick | a | row |
| 13 | `stations/prs/store.ts:452,610,941` | continueSession | station relaying another session / his rebase | a | row |
| 14 | `stations/prs/store.ts:1041` Push → "Push it." | continueSession | station phrasing his press | a | row — see Q2 |
| 15 | prs `send/answer/fix/review` → `relaySaid` (`lib/lane-session.ts:33`) | prompt, recall = text | the person (or PRs lead, `(via PRs lead)`) | c | his bubble |
| 16 | prs `choose` → `relaySaid` with the option label | prompt, recall = label | the person's pick | c | his bubble, the label as his answer — see Q3 |
| 17 | Backlog spec/build briefs `stations/backlog/briefs.ts:26,67`, reopen `store.ts:223`, `tellProposer` `:135`, `lanes.ts:108` | spawn / continueSession | station (his instruction appended raw) | a | row — see Q4 |
| 18 | `stations/backlog/station.ts:230` conversation brief | spawn prompt | station + his notes | a | row |
| 19 | `stations/retrospective/station.ts:91,103,116,120` | spawn / continueSession | station | a | row |
| 20 | `stations/retrospective/station.ts:107` discuss follow-up | continueSession, recall null | **the person's typed words** | c, but lands as a | row from the station — see Q1 |
| 21 | `stations/upkeep/station.ts:129,176,197,205,225,306,323` | spawn / continueSession / send | station | a | row |

## Decisions

1. **One marker.** `said?: Said` on transcript rows and queue entries (wire
   key renamed from `mail`, which shipped today and is not installed).
   `Said = { letters }`; a `Letter` is `{ from: Speaker, mail: MailStamp | null,
   content }`, `Speaker` is session | station | user | tend, `content` is
   words | board-comments | board-reply. The renderer reads nothing else.
2. **Two readers, one stamp.** Mail keeps reading its own framing (old history
   included). Prompts a station or Tend speaks have no framing — adding one
   would change what every agent reads — so `sendPrompt`, the one place a
   prompt goes to a program, keeps `{ by }` on the session's existing
   `sent-turns` shelf by the fingerprint of the words the program echoes
   (handoff envelope stripped) before sending. `withSaid` reads either. Every
   program's echo carries the same words: tested for Claude Code, Codex and Pi
   transcripts, and event programs get the daemon's own echo.
3. **Who speaks is decided where it is known.** `session-host`
   `conversationPrompt`: the person's composer, or a station passing the
   person's `recall`, is the person; a station prompt with `recall: null` is
   the station's. Spawn prompts: a station's spawn is the station's, the
   person's spawn is his, a repair brief is Tend's. The conversation host takes
   a required `PromptVoice`, no default.
4. **The later keep wins.** The shelf is keyed by the words, so the person
   typing exactly a station's words makes them his from then on (all rows
   with those words). Accepted: identical words are the same text either way.
5. **Not the person's prompt.** Like mail: no `lastPromptAt` (the Workers
   view's "prompted at" now follows only his own prompts), no recall, no fork
   point, never withdrawn into the composer (a station's queued prompt goes
   back to Tend's hold), held turns drain in runs of one speaker.
6. **Board comments.** The letter is parsed from the daemon's own comment text
   (`packages/protocol/src/board-comment-letters.ts`, round-trip tested against
   `commentBatchMessage`/`commentReplyMessage`). Each comment's place opens the
   board through the Desk (`useDeskAim().showBoard`, which aims by selector);
   a board the Desk does not hold (a station's board) names the place without
   a link.
7. **Kit.** `MailTurn`/`MailHeading` renamed `FoldedTurn`/`FoldedHeading`
   (icon, verb, party, gist) — one component family for mail, station, Tend
   and comments. `data-turn="said"`. No left rule beyond the trace fold
   rule, no caption, no countdown; the comment place is a reference chip with
   a pointer glyph.

## Evidence

Visual harness state `chat-said` / `chat-said-dark`:
`said/desktop-light.png` (folded: station brief, Tend continue, the person's
turn with a selection chip, 3 comments, a waiting station prompt),
`said/desktop-light-open.png`, `said/desktop-dark-open.png`,
`said/narrow-dark-open.png`.

## Questions for Brian

1. **Retrospective `discuss` follow-ups** (`stations/retrospective/station.ts:107`)
   relay your typed words through `continueSession` with `recall: null`, so
   they now read as the Retrospective station's. Pass your words as `recall`
   (then they are your bubble), or keep them the station's?
2. **PRs Push** ("Push it.", `stations/prs/store.ts:1041`) is the station
   phrasing your press. It now reads `Message from prs`. Right, or should a
   press-phrased prompt be yours?
3. **Option picks** (`choose` → the label with `recall`) stay your bubble,
   including when the PRs lead picks (no "(via PRs lead)" mark — the scout
   found `choose` never runs `hand.said`). Mark the Lead's picks?
4. **Backlog** spec/build briefs append your instruction raw (no `says:`
   marker) inside the station's brief; the whole brief is one station row. Want
   your part marked inside it, or split out as your own turn?
5. **Station names.** A station sender shows its id (`prs`, `safety`), as
   mail did. Use the station's title instead?
6. **Forks/handoffs.** A forked session's carried rows lose a station stamp
   (the record lives on the source session's shelf), so they read as your
   bubbles there. Worth carrying the records with the fork?

## Brian, 2026-10-14 — rulings, as built

1. **His words are his bubble.** Retrospective follow-ups relay his words
   with their recall (`relaySaid`, revived first when the discussion rests).
   PRs `choose` words the label through the hand like every Lead relay:
   `(via PRs lead) <label>` when the lead picks; a subject the lead may not
   speak for refuses the pick as it refuses his words. Backlog: a lane's
   `instruction` keeps who said it (`Said`); his words leave the brief — the
   spec worker hears them after it as his turn, a builder's `delegate`
   request carries them as `instruction` and Workers prompts them right
   after the goal. A builder's `unclear` questions (an agent's) still ride
   the brief. "Push it." stays the station's.
2. **Station titles.** `Speaker` station is `{stationId, title}`; the daemon
   resolves the title from the state's station records when it stamps a row
   (`stationTitlesOf`), so a rename shows on the next read. Records keep the
   id only. The renderer draws `from.title`.
3. **Forks carry marks.** Carried prefix rows (`ConversationPrefixRow`) keep
   the `said` and `turn` stamped where they were said, in the handoff file;
   `withSaidRows(reading, rows, carried)` keeps them for the first `carried`
   rows. Covers forks and program switches.
4. **Keyed by turn.** No program reports an id on its echo that Tend can read
   (`detail` is opaque; Codex's live cursors differ from its rollout's), so a
   turn is the n-th time its words reach this history: `spokenTurnKey(nonce
   of the carried history, words, occurrence)`. `sendPrompt` claims the next
   occurrence after every row and every unechoed send; a refused send and a
   withdrawn queue give theirs back; the person's send writes `{by: person}`
   only over a station's record that never became a row. Records keyed by the
   words alone (alpha.105) still read as a fallback, since transcripts
   written today carry them. Limit: a tail read past 50 000 rows drops the
   head, and counts then start late.
5. **Backlog activation per run.** `activationScopeOf` like PRs; the shared
   `activationOf` is gone.

Evidence: `said/rulings-desktop-light.png` (Pull Requests and Safety by
title, the Lead's `(via PRs lead)` relay as his bubble),
`said/rulings-desktop-light-open.png`, `said/rulings-desktop-dark-open.png`.

## "Message from you [tend board comments] 8 comments…" on alpha.105 (2026-10-14)

Brian saw a board-comment batch as `Message from you` with the raw header as
its gist. The reader on main reads every real delivery: the six Pi and nine
Claude Code turns on the devbox that carry `[tend board comments] N comments`
(including his 8-comment batch, `sess-7d128ce2-4a44`, 19:11) all read back as
`board-comments` letters.

The installed build does not carry the reader. Its daemons
(`Contents/MacOS/tend-daemon`, `Resources/tend-daemon-linux-x64.mjs`, the
same bundle running on the devbox) still decode letters as
`["stamp", "body"]` and hold no `board-comments` literal, and
`sessions.transcript` answers that row with the 0521a3c0b stamp
(`mail: {letters: [{stamp: {sender: {kind: "user"}}, body: "[tend board
comments] 8 comments…"}]}`) — exactly the old row's look. The binaries are
dated 13:43; the release commit `1c38946ef` was authored at 13:25 and
rebased onto `c51f4ebcc` only when it was pushed at 13:44, so alpha.105 was
built from the tree before the said work. The next release carries it.

Hardened anyway: the letter's writer (`commentBatchMessage`,
`commentReplyMessage`) and the mail framing's writer (`mailDeliveryText`)
now live beside their readers in `packages/protocol`, the `chat-said`
fixture is written by them, and tests read real-shaped batches through the
Claude Code and Pi transcript readers. The shared row is `FoldedTurn` /
`FoldedHeading` (`data-turn="said"`), since comments are not messages, and
clicking a party that is plain text (a board name) opens the row.
Evidence: `said/real-shape-desktop-light.png`,
`said/real-shape-desktop-light-open.png`,
`said/real-shape-desktop-dark-open.png`, `said/real-shape-narrow-dark-open.png`.
