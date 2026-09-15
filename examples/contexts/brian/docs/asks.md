# Asks

An ask is a question with an answer slot: who asked, whom, about what, what
came back, and whether the asker has heard it. `lib/asks*.ts` is the record
and the two verbs; a context mounts them and reads its rows off the record.
Workers mounts it first (a builder asks Brian from its row); the Backlog's
ticket adapter is beside it in `contexts/backlog/asks.ts`, to be mounted by
the verbs-and-briefs lane.

```
asks.ts          the shape, its decode, the row shape and the words   (safe in a view)
asks-rows.ts     a session row's second line; the inbox rows          (safe in a view)
asks-record.ts   the one durable file, synchronous, settle by id      (node)
asks-actions.ts  `ask` and `answer`, the routing table, delivery      (node)
```

The files sit flat in `lib/` because a `lib/` sub-folder is transferred as
its own unit: a module under `lib/asks/` importing `../decode` reads as
outside the context (`source-collection.test.ts`, "the context transfer
layout is ambiguous"), and this lib rides `decode`, `durable-file`,
`private-state` and `caller`.

## The record

`Ask = {id, from, about, to, question, kind, options, askedAt, answer}`.

- `from` and `to` are the same `Party` — `{kind: "you"}`, `{kind: "session",
  id}`, `{kind: "ticket", id, comment?}`, `{kind: "slack", channel, thread}`.
  In this lane `to` takes you, a ticket or a Slack thread; a session recipient
  is the messaging lane's (L7), and adding it changes no other field. Only a
  session or you asks.
- `about` is a ref, `{kind, id, url?}` — the same shape a session refs — and
  never a field of the subject: a ticket row's `Asks you` is a join on it. An
  agent that names none gets its own session's first ref.
- `kind` is `text | select | confirm`; `options` is a select's own.
- `answer` is `{by, at, value | confirmed, deliveredAt, deliveryError}` or
  null. `deliveredAt` is when the asker's mail landed; while it is null with
  an error beside it, the answer stands and the next press delivers again.

One file, `$XDG_STATE_HOME/tend/asks.json`, shared by every context that
mounts asks (the ownership ruling: one ask shared by every context). Every
write re-reads the file and changes one ask by id, synchronously, so a check
and its write never interleave — two bundles in one daemon process cannot
un-settle an answer, and a lost write is an ask still open, never an answer
misdelivered. A file that does not read as the record is refused by name.

`settle(id, answer)` is once: the same answer again is the standing one; a
different one is refused with what was accepted (HR-01's exact-retry rule).

## The words

Read top-down off the record (`wordsOf`), only an ask to you is attention:

| the ask | the row's word | dot |
| --- | --- | --- |
| answered | `Answered` | — |
| `to: you` | `Asks you` | amber |
| `to: {ticket}` | `Asked on THE-1` | — |
| `to: {slack}` | `Asked #product` | — |

`shapeOf(ask)` is the `ConversationAsk` the row answers in — the ask's id is
the request the answer names; a **confirm stands as a Yes/No select**, since
the kit's permission shape says Allow · Deny, which reads wrong for "Should I
split this?". `lib/ask-answer.tsx` is unchanged.

## The verbs

`ask` (`access: "all"`, an agent's; `from` is the caller's session, wire
truth) records and routes by `to`, a table ending in `always`:

- you → recorded; the words tell the agent to end its turn and wait for mail.
- ticket → the mounting context's ticket adapter posts the question as a
  comment in the asker's name, *then* the ask is recorded with the comment's
  id on `to`; a context that mounts none refuses by name (Workers: "delivers
  no ask to a ticket; ask through the context that owns the ticket").
- slack → the worker has already posted through its own Slack tool, behind
  the per-message permission; the ask is recorded with the thread. The words
  tell it to add a monitor that mails it the thread's reply. Brian's paste on
  the row is the fallback.

`answer` (`access: "user"` — Brian's alone in this lane; L7 revisits) is one
verb over a two-row table: a `requestId` the record knows is answered on the
record — `responseOf` turns the row's press into the record's answer (Yes/No
→ `confirmed`, an option must be one of the select's) — and delivered to the
asker by `sessions.send` (the mail seam: a running agent hears it at the end
of its turn, a resting one is revived); any other request is the mount's
`otherwise` — pi's dialog over `sessions.respond` on Workers — or refused by
name where there is none.

`settleAndDeliver(record, sessions, id, answer)` is the shared path the
adapters' return legs use too.

## The rows

`rowAskOf(asks, sessionId)` gives a session row its word, whether it needs
Brian, the question as its hand line and the shape to answer in. On Workers,
`view-model-rows.ts` folds it in after the roster's own reading
(`withRecordAsk`): the record speaks before pi's dialog, `work` becomes
`needs` only for an ask to you, and `life` stays the process's (WK-02 — the
desk header reads the same). The view answers a row whose `ask` stands
whatever its life, so a wait on a ticket or a thread takes a paste.

`inboxRowsOf(asks, sessions)` lists the open asks to you from sessions on the
board as `needs` rows with `reply: {action: "answer", input: {sessionId,
requestId}}` and the asking session as target; Workers publishes them beside
the roster's own. ⌘K's Needs you reads the row states (L1), so the amber row
is what it lists; the Inbox keeps the row until it is answered.

## The ticket adapter (`contexts/backlog/asks.ts`)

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
- `askOnTicket(asks, id)` is the ticket row's `Asks you`; `waitOnTicket` the
  crew strip's `Asked on THE-1`; `withAsks(subjects, asks)` folds the open ask
  to you about each ticket into `memory.question`, so `hasNoOpenQuestion` and
  the `Asks you · …` situation read the record without knowing it. The Backlog
  files no `question` report; prs still reads `memory.question` from its own
  report.

The mount, for the verbs-and-briefs lane, is three lines on `context.ts`:
`askActions({record: asksRecord(), adapters: {ticket: ticketAdapter(post)}})`
spread into `actions`, `ticketAnswers` + `settleAndDeliver` on every read,
and `withAsks` in the store's `build`.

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

Tests: `env -u CLAUDECODE bun test contexts/brian/lib/asks.test.ts
contexts/brian/contexts/workers contexts/brian/contexts/backlog/asks.test.ts`
from `examples/`.
