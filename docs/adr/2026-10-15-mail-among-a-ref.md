# The mail among the sessions that share a ref

Date: 2026-10-15

Rulings: Brian, 2026-10-14/15 (R1–R3, R8 and §1.3 of
`backlog/projects/spec.md`). Builds on
[peers by shared ref](2026-10-15-peers-by-shared-ref.md) and
[mail metadata](2026-10-01-mail-metadata.md). Slice 5 of the Projects feature.

## Context

The agents on one project already find each other (`sessions.peers`) and
mail each other (`sessions.send`). Brian's project desk on Backlog shows the
talk between them as one thread, and the project lead reads that thread
(R12, R14). The talk is scattered: every message sits in its recipient's
mailbox, and once delivered it is also a row in the recipient's transcript,
read back from Tend's `[tend mail]` framing into `said.letters`.

Station code sees only its own sessions' mailboxes and agents only their own,
so no caller can gather the thread. Only the daemon holds every mailbox.

## Decision

1. **`sessions.mailAmong({ ref, before, limit })` is a core read.** It
   answers the messages one member sent another, where the members are the
   sessions `sessions.peers` lists for `ref`: listed, standing anywhere or
   archived, carrying a ref of that exact kind and id. The caller is a
   member too. `apps/daemon/src/sessions/session-peers.ts` owns it beside
   `peers`.

2. **The mailbox is the source.** The read walks the members' mailboxes in
   the state document, the record `sessions.messages` reads and the one the
   transcript's mail rows are framed from. It keeps no store of its own. The
   transcript rows are not the source: a row names its sender only by the
   callsign printed in its header, carries no delivery, exists only once the
   program heard it, and sits in a program session file per member that would
   have to be read whole on every draw.

3. **Both ends carry the ref.** A message counts when its recipient is a
   member and its sender is another member's session (`from.kind: "agent"`),
   as §1.3 says: "whose sender also carries it". Left out:
   - mail between a member and a session without the ref, either way;
   - mail from a station or from the person, and mail addressed to the person
     (`to: { kind: "user" }`);
   - mail from an unlisted session or to one, and mail from a deleted session;
   - mail a session sent itself through a station action (recipient and
     sender the same session).

   Mail a station's action sends while a member's call runs is that member's:
   the mailbox records the calling agent as `from` and the action as `via`.
   Delivered to another member it is in the thread like any other message.

   An archived member's mail is in, sent or received.

4. **Each message.**

   ```ts
   {
     id: string                      // the mailbox message's id
     revision: number                // its number in the recipient's mailbox
     at: string                      // when the daemon committed it (createdAt)
     from: { id: string; callsign: string }
     to: { id: string; callsign: string }
     delivery: "queue" | "steer"
     body: string
     tags: string[]                  // the station's declared tags, unprefixed; [] when none
     via: { stationId: string; action?: string } | null
     spoken: boolean                 // the recipient's program has been handed it
   }
   ```

   A transcript row has no id of its own. The message's place in the
   recipient's transcript is `(to.id, revision)`: the row that heard it
   carries a letter whose `mail.revision` is that number. The desk opens the
   recipient's transcript and finds that letter.

5. **Oldest first.** Messages are ordered by `at`, then by recipient id, then
   by revision. `at` comes from the daemon's injected clock at the commit
   that appended the message, so it is the order the daemon took them in.

6. **Pages with a required bound.** `limit` is required, an integer from 1
   to `MAIL_MAX_PAGE` (32), the bound a mailbox page already has; anything
   else is refused. `before` is required: null asks for the newest messages,
   and a cursor from a previous answer asks for the messages before it. A page
   is the newest `limit` messages before `before`, oldest first, the way a
   transcript reads `recent` and then `older`. The answer's `older` is the
   cursor for the page before, or null when the page holds the oldest message
   the mailboxes keep. A cursor names the sort key of the page's oldest
   message, not the message, so it still works after that message is trimmed.
   A malformed cursor is refused.

7. **Reach is `peers`'s, unchanged.** An agent asks only with a ref it
   carries. Station code (`tend.sessions.mailAmong`) asks with a ref one of
   its own sessions carries, or one that some listed session points at it
   through `target.station`. A ref only an unlisted session points at the
   station grants nothing. The person has no direct read: the desk is
   station code and asks for them, as with `peers`.

8. **Agent base reach.** `sessions.mailAmong` joins `AGENT_BASE_TOOLS`; the
   procedure enforces the ref on every call. Its tool description names the
   refs the calling session carries, the way `sessions.peers`'s does.

## Rejected alternatives

- **Read the transcripts.** It would give the whole history, but not the
  shape: no delivery, sender by printed callsign only, and only mail already
  heard. Every read would parse every member's program file.
- **A thread log kept beside the mailboxes.** A second copy of mail that
  every send, trim, archive and delete would have to keep in step. The
  peers ADR rejected the same shape for rosters.
- **No bound.** A mailbox may hold up to 1,000 unheard messages of up to
  16 KiB each, and a project may have many members. Every other mail and
  transcript read is paged.

## Consequences

- The thread shows what the mailboxes keep. A conversation's mailbox keeps
  every message not yet spoken, and of the spoken ones only the newest eight
  within 32 KiB (`mail-tail.ts`). Older mail falls out of the thread; the
  recipient's transcript still shows it.
- A `ticket-note` Backlog delivers while the sender's `ticketNote` call runs
  is the sender's mail, `via` Backlog `ticketNote` (ruling, Brian,
  2026-10-15): when sender and holder both carry the project ref it is in
  the project's thread. A note Backlog holds and delivers from a later pass
  of its loop has no call running, so it is station mail and is not in the
  thread; carrying the sender's name across the hold needs a core seam that
  does not exist yet.
- Like `peers`, the read sees one daemon's sessions (R7).
- Stamping a ref now also shares the mail between the sessions that carry
  it. A ref shared by accident shares that mail.
