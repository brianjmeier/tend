# Context requests: a context addresses only contexts on its own daemon

Status: accepted — Brian ruled SDK-08 on 2026-09-23 (backlog/decisions.md,
"more rulings"): build the SDK verb, a daemon-held, restart-safe request that
carries its sender's identity and is visible to Tend; the receiver reads
pending requests through its ordinary loop, with no new section. The
namespace `tend.requests.*` is proposed here for his confirmation.

A context could not ask another context for anything. Brian's setup built the
verb itself: `examples/contexts/brian/lib/requests.ts`, an on-disk queue per
receiving context under `$XDG_STATE_HOME/tend/requests/<to>/`, drained by the
receiver's loop. Three protocols stood on it (Backlog asks Workers for a
builder, a Worker hands its PR session to PRs, the asks' delivery), and where
one process-wide resource had to be shared across per-context bundles the
setup reached for `globalThis` instead, because the daemon held nothing one
context could hand another.

## Decision

1. **One queue, held by the daemon.** `tend.requests.open({ to, kind, input,
   id? })` commits a `ContextRequest` to the state document through the one
   writer and answers `{ id }`. It is durable at that commit: the writer syncs
   the file and keeps its generations, so a request survives a restart between
   open and settle. `settle`, `forget` and the `list` read complete the
   catalogue entry; all four ride the one descriptor catalogue, so the CLI,
   the pi extension and agent guidance hold them with no second list.

2. **A context addresses only contexts on its own daemon.** `to` must name a
   context record in the daemon's document at the commit; anything else is
   refused: "No context `<to>` on this daemon; a request reaches only contexts
   this daemon holds." A context declared on a remote machine is hosted by
   that machine's daemon and is not in the reading daemon's document, so it is
   not addressable from here, and a request never crosses the machine link.
   Routing across daemons would need an authenticated forwarding path, a
   remote owner for the queue and an answer to where the request is durable;
   none of that exists, and a request that silently travelled would be
   neither restart-safe nor visible on the daemon that took it. A forwarded
   agent identity reaches action routes only, so it reaches no request verb
   either.

3. **The sender is stamped, never read.** `from` is the verified caller as a
   `MessageAuthor` — context code (an owned workflow node is itself), an
   agent's session, or the person (a paired phone is the person, as
   everywhere). `settle` authorizes the receiver against the document: the
   addressed context's own code, or a session that context holds — and the
   person, whose reach is every verb on every context. Whoever answers is
   stamped on the outcome as `by`, so the sender and the receiver's code can
   tell the context's own answer from a session's or the person's. `forget`
   is the sender's once the request is answered, and the person's for any
   request, pending or not. Reopening an `id` answers the standing request
   only when `to`, `kind` and `input` are the same; anything else is refused,
   so a caller never takes a request it did not open for its own.

4. **Tend interprets nothing it is handed.** `kind` is a well-formed label
   (`^[a-z][a-z0-9-]{0,63}$`) no core path reads; `input` and `result` are
   opaque JSON of at most 16 KiB. Tend shows the requests waiting for a
   station as a neutral count on the station's page and lists them
   verbatim; it decodes nothing and has no per-kind path. The one hand on a
   row is the person's Refuse (Brian, 2026-09-24): a one-line reason,
   settled as the person over the same `requests.settle`.

5. **Props, not polling.** The receiver reads `ctx.requests` (pending,
   oldest first) on its next ordinary run and the sender reads `ctx.asked`
   (everything it opened, until it forgets). There is no wake, no new section
   and no timer: a loop that settles a request is the same loop that looks at
   the world.

6. **One total order, honest as contexts come and go.** The document keeps
   the list in commit order (`openedRevision`), so two concurrent opens stand
   in the order the writer applied them. When a receiver's record leaves the
   document, the owner refuses every request still pending to it in its name
   ("Context `<to>` is no longer on this daemon."), and the sender reads that
   refusal. A receiver that is only failing to load keeps its record — and its
   requests stay pending and visible. A request whose context sender has gone
   is dropped once it is no longer pending: a context comes back under its
   id, which is its identity everywhere in Tend (sessions, mail, lifecycle
   owner), so what it still waits on waits for it. A request whose session
   sender has gone — neither on the board nor archived — is dropped at once,
   pending or not: that session will never read an answer, and what it asked
   must not hold a receiver's room. The sweep runs as the owner starts, so a
   daemon that stopped between a departure and its sweep finishes it at boot.

7. **Bounds refuse; nothing is dropped to make room.** 256 pending per
   receiver, of which one sender holds at most 64 so that no single sender
   fills a receiver for the others; 256 unforgotten per sender; 16 KiB per
   input or result; a refusal of one line. After shutdown begins, every write
   refuses with the daemon's shutdown sentence. The rules — who may do what,
   every bound and every refusal's words — are one module
   (`packages/tend/src/request-rules.ts`) that the daemon applies inside its
   commit and the request test kit applies to an array, so a userland test
   refuses what the daemon would.

8. **Reads are scoped like the verbs.** The person reads every request;
   context code reads its own by default and any context by name; a session
   reads the requests of the context that holds it and those it opened; a
   session-owned context reads only its own. A remote station's list is read
   from the machine that holds it — the read crosses the link, the request
   never does. So does the person's Refuse on one of its rows: the settle
   names the station (`contextId`), goes to the machine that holds it, and
   is refused there when the request neither is addressed to nor was opened
   by that station.

## Consequences

- The state document is schema version 4; the 3 → 4 rung adds an empty
  `requests` list, and a version-3 build refuses a version-4 file by name.
- A context on another machine is reached as it is today — through mail or
  an authored action — until a cross-daemon request is designed on its own.
- Brian's `lib/requests.ts` becomes an adapter over the verb and is then
  deleted; the `globalThis` gates become PRs answering other contexts'
  `github` requests. Because nothing merged between the two steps, the
  one-time carry-over of the old on-disk queue stays in Brian's setup
  (`lib/legacy-requests.ts`): senders re-open what they still wait on,
  receivers answer through the verb what the old queue already answered,
  and Workers drains the lines node trees written before the verb still
  file there.
- A request from a context that left only for a moment (its directory
  briefly absent with no session in it, or a trip to a remote machine and
  back) loses an answer its sender had not yet forgotten. Keeping answers
  for departed contexts would keep every answered line of every workflow
  node that ever ran; a sender that must not lose an answer copies it into
  its own state and forgets the request.
