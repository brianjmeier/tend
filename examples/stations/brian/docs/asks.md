# Asks

An ask is a question with an answer slot: who asked, whom, about what, what
came back, and whether the asker has heard it. `lib/asks*.ts` is the record
and the two verbs; a station mounts them and reads its rows off the record.

**Questions to the person are not here.** An agent asks the person with
Tend's `sessions_ask`: the question stands on the asking session's board in
the `tend-asks` widget, and the answer reaches the agent as mail from Tend.
The record holds only what Tend does not own: a question on a ticket or in a
Slack thread. `ask` with `to: {kind: "you"}` is refused with "Ask the person
with sessions_ask; it puts your question on your board." and a person's own
call of `ask` is refused. A question to the person that was open here when
this changed is moved once (below).

```
asks.ts          the shape, its decode, the row shape and the words   (safe in a view)
asks-rows.ts     a session row's second line                          (safe in a view)
asks-record.ts   the one durable file, synchronous, settle by id      (node)
asks-actions.ts  `ask` and `answer`, the routing table, delivery      (node)
```

The files sit flat in `lib/` because a `lib/` sub-folder is transferred as
its own unit: a module under `lib/asks/` importing `../decode` reads as
outside the station (`source-collection.test.ts`, "the station transfer
layout is ambiguous"), and this lib rides `decode`, `durable-file`,
`private-state` and `caller`.

## The record

`Ask = {id, from, about, to, question, kind, options, askedAt, answer}`.

- `from` and `to` are the same `Party` — `{kind: "you"}`, `{kind: "session",
  id}`, `{kind: "ticket", id, comment?}`, `{kind: "slack", link}`.
  `to` takes a ticket or a Slack thread; `you` is only what an older build
  recorded. Only a session asks.
- `about` is a ref, `{kind, id, url?}` — the same shape a session refs — and
  never a field of the subject: a ticket row's `Asks you` is a join on it. An
  agent that names none gets its own session's first ref.
- `kind` is `text | select | confirm`; `options` is a select's own.
- `movedTo` is the id of the board question that took an older `to: you` ask
  over, or null. A moved ask is no longer open. The file is version 2; version
  1 reads as never moved.
- `answer` is `{by, at, value | confirmed, deliveredAt, deliveryError}` or
  null. `deliveredAt` is when the asker's mail landed; while it is null with
  an error beside it, the answer stands and the next press delivers again.

One file, `$XDG_STATE_HOME/tend/asks.json`, shared by every station that
mounts asks (the ownership ruling: one ask shared by every station). Every
write re-reads the file and changes one ask by id, synchronously, so a check
and its write never interleave — two bundles in one daemon process cannot
un-settle an answer, and a lost write is an ask still open, never an answer
misdelivered. A file that does not read as the record is refused by name.

`settle(id, answer)` is once: the same answer again is the standing one; a
different one is refused with what was accepted (HR-01's exact-retry rule).

## The words

Read top-down off the record (`wordsOf`); an ask to you is a leftover of an
older build and is never drawn on a row:

| the ask | the row's word | dot |
| --- | --- | --- |
| answered | `Answered` | — |
| `to: you` | `Asks you` | amber |
| `to: {ticket}` | `Asked on THE-1` | — |
| `to: {slack}` | `Asked #product` | — |

`shapeOf(ask)` is the `ConversationAsk` the row answers in — the ask's id is
the request the answer names; a **confirm stands as a Yes/No select**, since
the kit's permission shape says Allow · Deny, which reads wrong for "Should I
split this?". `lib/ask-answer.tsx` prints each option's label and answers
with its exact value, in the common closed answer object (below).

## Questions

A program's dialog that asks several questions at once reaches the row as a
`questions` ask: one to thirty-two questions, each with its own non-empty id,
unique within the request. The id is the program's own and is what an answer
names — never a label or a position. Every question is a `select`, `text` or
`secret`; none is a permission and none nests a group. A group's answer is
`{kind: "answers", answers: [{questionId, answer}]}`, one leaf per question,
associated by question id and submitted **once** as a whole; the row marks
nothing answered until the daemon acknowledges, and a refusal keeps every
entry for the retry. A select's options carry the program's exact value and
its label (and the program's own description where it wrote one); the value
is identity and is never clipped. A select may take several values
(`multiple`) or the person's own words (`allowFreeform`); where it takes
both, words and values are exclusive, never one mixed answer. A group's
secret stays masked, and its sign-in address opens only when its own press
asks.

## The verbs

`ask` (`access: "all"`, an agent's; `from` is the caller's session, wire
truth) records and routes by `to`, a table ending in `always`:

- you → refused: "Ask the person with sessions_ask; it puts your question on
  your board."
- ticket → the mounting station's ticket adapter posts the question as a
  comment in the asker's name, *then* the ask is recorded with the comment's
  id on `to`; a station that mounts none refuses by name (Workers: "delivers
  no ask to a ticket; ask through the station that owns the ticket").
- slack → the worker has already posted through its own Slack tool, behind
  the per-message permission; the ask is recorded with the thread. The words
  tell it to add a monitor that mails it the thread's reply. Brian's paste on
  the row is the fallback.

`answer` (`access: "user"`, delegable to a session by a grant on
`sessionId`) takes the common closed answer object, decoded exactly:
`{kind: "choice", value}`, `{kind: "choices", values}`, `{kind: "text", text}`,
`{kind: "cancelled"}`, or `{kind: "answers", answers}` — one discriminator and
only its own field. It is one verb over three rows, by the `requestId`:

- a request the record knows is answered on the record — the object's choice
  or reply becomes the record's `{value}` (a confirm's Yes/No option still
  records `confirmed` through `responseOf`) — and delivered to the asker by
  `sessions.send`;
- a question on the named session's board (a core ask; an older record id that
  was moved there reaches it too) is answered through `sessions.answerAsk`
  *for the person*, `by` the calling session, and only for the person's
  double: the person answers on the board. One value per question: an
  option's label or words, a several-question ask by `{kind: "answers"}`
  naming each question's number as `questionId`. Tend refuses the double on
  any question that is not an agent's own: a station's (a replacement's
  confirm) and Tend's (a sign-in). The agent hears `Answered by <name> for the
  person.` beside the answer;
- any other request is the mount's `otherwise` — pi's dialog over
  `sessions.respond` on Workers — or refused by name where there is none. The
  station's own `confirmed` is refused for a program's dialog: a permission's
  verdict is the program's own option.

`settleAndDeliver(record, sessions, id, answer)` is the shared path the
adapters' return legs use too.

## The move

`moveOpenAsks` (`lib/asks-move.ts`) runs once per activation, on the first
pass of Workers' loop. Each open `to: you` ask whose asking session stands on
the station's board is raised on that session's board by the station — the
question text (cut to a board question's length), a select's options (a
confirm's Yes · No) as labels with the label for what they do, `Moved from
Workers' earlier question.` as the reason, waiting — and the record marks it
moved to that question's id. A pass that died between the two finds its
question on the board again rather than asking twice. An ask from a session
that left the board stays in the record untouched. A replacement staged behind
a moved confirm lands on the board's Yes, whichever id the Worker holds.

## The rows

`rowAskOf(asks, sessionId)` gives a session row its word, whether it needs
Brian, the question as its hand line and the shape to answer in — for a
ticket or a thread only. On Workers, `view-model-rows.ts` folds it in after
the roster's own reading (`withRecordAsk`). A Worker with a question waiting on
its board reads `needs you` from Tend's own count (`asks.waiting` on the
session), through the same `sessionLife` the other stations use; its Answer
press opens the session, where the board stands at the questions page (the
kit's `openSession` takes no board target, but Tend reveals the questions
page whenever a question is raised).

⌘K's Needs you reads the row states (L1), so the amber row is what it lists
until the ask is answered.

## The ticket adapter (`stations/backlog/asks.ts`)

- `ticketAdapter(post)` posts `Question from <session>: …` (a select's
  options and a confirm's Yes · No listed under it) through `post` — the
  source's `comment`, or under Spec's ask mode the desk's proposal seam; the
  mount decides which — and keeps the comment's id when the source answers one.
- `answerFrom(ask, comments)` is the first comment after `askedAt` that is
  not the question (by id when the source answered one, by time otherwise);
  `ticketAnswers(asks, tickets)` is that over every open ticket ask, for the
  store to settle on every read — a comment posted while the daemon slept
  still answers. A later comment never un-specs and never answers a settled
  ask. `Ticket.comments?: {id, body, at}[]` is the contract's new optional
  field for it; `TicketSource.comment` may answer the comment's id.
- `waitOnTicket` is the crew strip's `Asked on THE-1`; `withAsks(subjects,
  sessionAsks)` sets each ticket's `memory.question` from the open questions
  on the board of the session bound to its spec lane, and nothing else: a
  question the station filed itself no longer shows or blocks. It also sets
  `asked` on the subject, so `hasNoOpenQuestion`, the `Asks you · …` situation
  and the desk's list of questions (each option with what it does) read the
  board without knowing it; the Answer press opens that session. Any open
  question holds Start, waiting or not, because a question on the ticket should
  hold it; the Workers rows and `isAsking` count only questions the Worker
  waits on. The Backlog files no `question` report; prs still reads
  `memory.question` from its own report.

The Backlog mounts it on `station.ts`: `askActions({record, adapters:
{ticket: ticketAdapter(comment)}})` into `actions` (redrawn the moment an ask
or an answer lands), `ticketAnswers` + `settleAndDeliver` on every read, and
`withAsks` in the store's `build`, fed the asks of its own sessions.

## What is not here

- A session recipient, the wait words `Waiting on builder` · `Asked by spec`,
  and the escalation of an asked session that leaves the board — L7, after a
  discussion.
- A daemon-side Slack watch: the Mac has no Slack read seam, and every Slack
  call is the worker's own MCP behind a permission. A daemon watch would need
  a Slack read token on the Mac; until then the asking worker's monitor
  watches its own thread and mails it, and Brian pastes the reply on the row.
  A Slack ask a worker heard through its monitor stays open on the record
  (its row says `Asked #product`) until Brian pastes or L7 lets an asker
  settle its own ask — `answer` is user-only here by ruling.
- prs's `question` report and lib/lanes' `hasNoOpenQuestion` are unchanged.

Tests: `env -u CLAUDECODE bun test stations/brian/lib/asks.test.ts
stations/brian/stations/workers stations/brian/stations/backlog/asks.test.ts`
from `examples/`.
