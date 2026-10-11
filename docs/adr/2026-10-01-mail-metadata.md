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
   the sender reads that answer.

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
