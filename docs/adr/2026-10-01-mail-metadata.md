# Mail carries stamped metadata; sessions.send is the one way words move

Date: 2026-10-01

Rulings: Brian, 2026-10-01 (answers to the eight questions in
`backlog/workers-collaboration/messaging-design.md` §7). Updates the SDK
mail contract and `2026-09-27-generic-session-grants.md`; follows
item 9 of `2026-09-30-agent-policy.md`. Closes WC-12 and WC-19.

## Context

Words reached another session two ways that disagreed. `sessions.send` asked an
agent for a grant per recipient; Workers' `message` action said "come here
instead", because only mail sent through it counted as a report — the daemon
signed a station handle's mail as the station, so a Worker's report arrived
from `station workers` and the roster was stamped on the side. A steer went
around the mailbox entirely as an undurable prompt. And because mail was only
a body, stations said what kind of mail it was by writing sentences into the
body ("The person answered: …", "Claim …") and parsing them back.

## Decision

1. **Mail has metadata beside its body.** Every message carries
   `meta: { delivery, via?, tags? }`. Nobody types it: the daemon stamps it in
   one place (`apps/daemon/src/sessions/session-mail.ts`) from the path the
   send came by and the configuration of the station on it — never from input.
   - `delivery` — `"queue"` or `"steer"`, as the sender named it.
   - `via` — `{ stationId, action? }`: the station whose action or closure the
     send went through, or, for an agent's direct send that its station's
     relations tagged, that station.
   - `tags` — at most eight, each `^[a-z][a-z0-9-]{0,31}$`, unique; present
     only with `via`.
   Meta bytes do not count toward the 1 MiB mailbox budget (a message's meta is
   bounded at a few hundred bytes, and the 1,000-message cap bounds the whole).

2. **Tags are configuration, per station, opaque.** Three sources, joined in
   order, deduplicated, bounded:
   - an action's `mail: { tags }` (`defineStation` actions) — every send made
     while that action runs;
   - the station's `mail: { relations(sender, recipient, ctx) }` — a pure
     function asked for every send an agent of that station authors, directly
     or through one of the station's actions;
   - a station closure's inline `tags` on `tend.sessions.send` (loop, arrival,
     lifecycle). The wire refuses `tags` from the person and the agent
     catalogue omits it.
   Core bounds, stores, compares on retry and prints tags; it never branches
   on one, and no tag name appears in `apps/daemon` or `packages/tend`. When a
   tag is printed, the daemon prefixes `via.stationId` (`workers/report`), so
   two stations' `brief` never read as one; storage keeps it bare.

3. **Who signs.** A station closure's mail is the station's. Mail sent from an
   action the person pressed is signed as the person (`{ kind: "user" }`), and
   from an action an agent invoked as that agent (`{ kind: "agent" }`), with
   `meta.via` naming the station and action either way.

4. **`delivery` is required, for every caller.** A send without it is refused:
   `sessions.send needs delivery: "queue" or "steer"; there is no default.`
   No warning period. Steer is durable mail spoken through the recipient
   program's steering mode; a program that cannot steer answers `queue`, and
   the sender reads that answer. Steer is the default Tend itself chooses
   (2026-10-20): the composer, permission verdicts, board comments and
   station notices all steer, and `queue` is for words that must wait for the
   turn to end. `delivery` itself stays required.

5. **Agents reach every session on their daemon.** `sessions.send` is in
   `AGENT_BASE_TOOLS`; no grant is consulted, and grants that name it are
   inert. Reading is unchanged: an agent reads only its own inbox.
   Cross-machine reach stays out of scope (the credential is per daemon).

6. **What the recipient sees.** Each delivered message opens with one header
   line Tend writes from the author and meta —
   `from session sess-x · via workers/reply · tags workers/answer · message 7` —
   then the body verbatim. The transcript prints the body, then one muted
   `from · via · tag` line under it; nothing is added to the body.

7. **Storage.** The state document's `mailMeta` rung, appended last on the
   ladder, moves each message's top-level `delivery` into `meta` (absent
   reads `queue`); no older message gains `via` or tags. The strict decoder requires `meta` thereafter. A
   message also keeps the `requestId` its sender named — the send's
   deterministic identity — so a sender recovering from an uncertain send
   finds its own message by it, never by matching words.

## Consequences

- A station that wants to say what kind of mail it is declares a tag instead
  of writing a sentence into the body, and station code reads `meta`, not text.
- A Worker's report is any mail it sends its supervisor: it is signed as the
  Worker whether it went directly or through an action, so `scanRests` reads
  authorship and needs no side stamp.
- Every station send must name its delivery on the first daemon that enforces
  it; the setup mirror ships in the same alpha.
- A body can still contain any text, including a line that looks like a
  header; the header is authoritative only because Tend writes it first.

## Amendment 2026-10-11: mail is heard, or it goes again

A supervisor never heard that its sub-Worker failed to launch, and an audit
found mail could be committed and then lost on the way to the agent. Mail an
action sends its own caller is signed as that caller, and delivery skipped
everything signed by its recipient. Mail held behind a running turn lived only
in memory. And delivery counted mail as delivered the moment it was handed
over, so the held copy could be lost with nothing sending it again: when the
program exited, when the session was rested, when the daemon restarted, or
when the send at the turn's end failed.

1. **Only an agent's own direct mail is withheld from it.** Mail signed by the
   recipient but sent through an action (`meta.via.action`) is a station
   addressing its caller, and is delivered.
2. **The mailbox records how far it was heard** (`mail.spoken`, the
   `mailSpoken` rung; older mailboxes count as heard through their revision).
   Mail is heard when the turn carrying it starts, or when the agent reads its
   own mailbox with `sessions.messages`. A station reading the mailbox never
   counts, even inside an action that agent invoked: station reads are signed
   by the station.
3. **Mail that is not heard goes again.** If held mail is dropped (the program
   exits, the session rests, the send fails), delivery starts again from the
   record. Like any mail to a resting session, it wakes the recipient. A
   daemon that boots delivers whatever its mailboxes have not heard. Delivery
   is at least once: a send that fails after the program took it may be
   spoken twice. It is never lost.
4. **A busy conversation holds mail instead of refusing it.** The mail is
   spoken when the operation ends, never during it: held mail drains only
   when no turn runs and the program reports no `busy` word, and it is retried
   whenever the conversation's lock is released.

## Amendment 2026-10-15: the station signs what it composes

§3 signed a station's action mail with the caller's hand. The PRs station's
own conflict brief during the person's Squash then read "from you · via
prs/squash", a Worker's report action read "from session ruby-pelican · via
prs/report", and a station pass that happened to run inside an action
(Backlog's roster read, PRs' roster, a Worker launch reconciling) sent its
talk-back, supervisor notices and watch mail as whoever pressed. Because a
`requestId` message's id digests its author, the same notice took a
different id depending on who triggered the pass, which broke exactly-once.

§3 is replaced by:

1. **What station code sends is the station's.** `tend.sessions.send` from a
   closure or an action is signed `{ kind: "station" }`, whoever pressed.
2. **A press is stamped beside it.** An action's `via` is
   `{ stationId, action, pressedBy }`, where `pressedBy` is the person or the
   agent that invoked it; `via` without an action names no presser. The
   header line says it (`from station prs · via prs/squash · pressed by the
   user · message 7`). That line is the only text form: the daemon writes
   it from a typed `MailHeader`, whose `via` is the station alone, an
   action with its `pressedBy` (the person, or a session by callsign), or,
   read back from mail delivered before presses were stamped, an action
   with no presser. Protocol reads a letter's sender once, where it decodes
   the mail: a station's own mail on a press is a `press` sender carrying
   the station's title, the action's title and the presser, and its stamp
   no longer repeats the `via`. Somebody else's relayed words keep their
   sender, with the `via` on the stamp. Every surface reads that resolved
   sender; the transcript heads it "Pull Requests · Squash by you", or
   "Squash by" the pressing session's chip.
3. **Somebody else's words are relayed, and stay theirs.**
   `tend.sessions.relay({ ...send, said })` passes on words the person or an
   agent typed: `said` is `{ kind: "user" }` or `{ kind: "agent", session }`
   by id or callsign, and is required. The message is signed as them, with
   the press beside it when an action relays it. A station's
   `mail.relations` is asked for a relayed agent's words, not for the
   station's own. Relay is on the station's handle only, never an agent
   tool: an agent's own words go out with `send`, signed from its session.
4. **A station's mail id is the station's.** It digests the station as the
   sender, so a pass's mail has one id whoever pressed the action it ran in.
   A retry from another run (a different action or presser) is the same
   mail, and the run that committed it first keeps its stamp. A retry from
   the same run must still stamp the same tags while the first stands; once
   the tail has let it go, the kept fingerprint of a station's mail leaves
   the run's stamp out, so a retry from any run is still the same mail.
5. **Storage.** The `mailPressedBy` rung gives each older action message the
   `pressedBy` it was signed with, which under the old §3 was its author.

Consequences: amendment 2026-10-11 §1 still holds (only an agent's own
direct mail is withheld from it), but a station addressing its caller now
reads as the station. The `requestId` keys PR #549 adds to talk-back and
watch mail rely on (4): the key is separate from the sender, and the sender
is now stable.

## Amendment 2026-10-15: a send can promise never to start a turn

Backlog mails a ticket note only to a holder whose turn is running, so the
note never wakes one (projects R16). It looked first and sent after; a turn
that ended in between turned the steer into a new turn. Mail the daemon had
committed could also outlive the turn it was meant for: delivery is handed
over after the commit, and mail held behind a turn starts the next one.

- **`when` is required on every send, as `delivery` is**: `"now"` sends
  whatever the recipient is doing, as before; `"running"` sends only into a
  turn already running. A send that names no `when` is refused:
  `sessions.send needs when: "now" or "running"; there is no default.`
- **`running` is checked in the write that commits the message**, beside
  `expectedInputRevision`: unless the recipient is alive and its
  conversation's status is `running`, the send is refused with
  `TurnNotRunning` (code `turn-not-running`) and nothing is written — no
  message, no input revision. Idle, waiting, compacting, failed, resting and
  terminal sessions all refuse it, and so do archived and deleted ones, so a
  sender that only tells a running session never meets another refusal.
  A mailbox read of a session neither standing nor archived is refused with
  `SessionNotFound` (code `session-not-found`).
- **`running` must steer.** Words Tend holds behind a turn are spoken as
  the next turn once it ends, so a `running` send that could only be held is
  refused at the send, writing nothing, with `RunningNeedsSteer` (code
  `running-needs-steer`): when it names `delivery: "queue"`, and when the
  recipient's program cannot be steered.
- **The message keeps `when: "running"`**, retained like the other send
  terms: a retry under the same `requestId` must name it too, and delivery
  honours it. A batch of mail that is all `running` is handed over only while
  the recipient's turn runs, and is never the reason a session is revived.
  At hand-over the conversation refuses it with `TurnNotRunning`, under its
  own lock, wherever it would otherwise hold it past the turn: the turn has
  ended there, the delivery would be queued, a usage-limit strategy governs
  the conversation, or another send holds its gate. Such mail waits in the
  mailbox for the next turn that runs for another reason; the daemon records
  the refusal and logs no failure. A batch with any `now` mail in it is
  delivered as before.
- The person's composer and Tend's own words send `now`; the CLI names it
  with `--when`.
- **A wait can name a running turn.** `sessions.await({session: {id, until:
  "running"}})` answers when that session's conversation turn runs, so a
  sender holding words for a turn reacts to the turn starting instead of
  polling for it, and still sends them `when: "running"`.
- **Every stored message names its `when`**, `now` included: there is no
  default. The `mailWhen` rung of the state ladder gives `when: "now"` to
  every message written before it that named none, live and archived, and
  the decoder refuses a current message without one.

## Amendment 2026-10-15: a mailbox read says what was spoken

Mail committed while its recipient runs can miss the hand-over and wait for
the recipient's next turn; a session archived first never hears it. Backlog
must know whether a ticket note was heard before it calls the note mailed,
and the note's mail is often the station's own, sent from its loop, so it is
not in `sessions.mailAmong`'s thread.

- **Each message `sessions.messages` answers carries `spoken`**: whether the
  recipient's program has been handed it, read from the mailbox's own
  `spoken` revision, as `sessions.mailAmong` reads it. No other record keeps
  it.
- Station code already reads any session's mailbox, archived ones included,
  so it finds its own send by `requestId` and reads `spoken` there.

## Amendment 2026-10-16: a station takes back unheard mail from an archived session

A held ticket note that falls back to a Linear comment was still waiting,
unspoken, in the mailbox of a holder archived before its next turn. Restored,
that holder would hear the note as well as find it on the ticket.

- Station code may withdraw its own message from an archived session's
  mailbox while it is unspoken: `tend.sessions.withdrawMail({id, requestId})`
  finds the message by the send's identity (recipient, this station as
  requester, `requestId`) and takes it out, answering `{withdrawn}`. A message
  already spoken, another station's, or none under that `requestId` leaves
  the mailbox as it was.
- A standing session's mailbox is refused: its mail may be in hand-over.
- It is a handle verb only; no agent tool and no wire verb.
