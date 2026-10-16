# Sessions that share a ref reach each other

Date: 2026-10-15

Rulings: Brian, 2026-10-14/15 (R1–R4 and R16 of
`backlog/projects/spec.md`). Builds on
[mail metadata](2026-10-01-mail-metadata.md) and amends
[generic session grants](2026-09-27-generic-session-grants.md).
Slice 1 of the Projects feature.

## Context

The agents on one project's tickets work at once across stations — one specced
on Backlog, one built on Workers, one reviewed on PRs — and cannot find each
other. `sessions.send` already reaches any session on the daemon, but an agent
has no list of sessions and station code sees only its own. What ties the
sessions together already exists: the station that starts a session stamps
`refs` on it (`{kind, id, url?, target?}`), and the daemon carries them through
spawn, rename, move and arrival. Only the daemon knows where every session
stands and whether it is archived.

## Decision

1. **`sessions.peers({ ref: {kind, id} })` is a core read.** It answers every
   session on this daemon whose refs hold one with that exact kind and id,
   wherever it stands, archived ones included (`archived: true`, standing under
   the station that owned it) and unlisted ones left out. Each entry carries
   `id, callsign, displayName, subtitle, refs, station: {id, name}, archived,
   glance` — `glance` is the station props' `ConversationGlance`, null for a
   terminal session.

   `refs` is every ref the peer carries, not only the one asked for. A peer
   may already read the other's whole transcript without a grant (decision
   3), so its refs are no more private than that transcript. And agents need
   them: a session finds its peer's ticket ref there to address a ticket
   note to that ticket.

2. **Reach is the shared ref itself; no grant.** An agent asks only with a ref
   it carries and is not its own peer; any other ref is refused with the reason.
   Station code (`tend.sessions.peers(ref)`) asks for a ref one of its own
   sessions carries — standing in it, in a station one of them owns, or archived
   from it. The person has no ref and no direct tool; the station's desk asks for
   them. The station that stamps refs is therefore the one that decides who sees
   whom.

3. **A session reads a peer's transcript.** `sessions.transcript` gains an
   agent projection: an agent reads, by id or callsign, exactly the sessions
   `sessions.peers` would list for a ref it carries — standing or archived,
   never unlisted, never itself — read-only. An archived peer reads from its
   resting history (the program's session file it kept when archived), even
   when the station that archived it is gone. Every other session's transcript
   stays closed to agents; station code still reads only its own standing
   sessions; the person's reach is unchanged.

4. **Core compares refs, never reads them.** Matching is `{kind, id}`
   equality; `url` and `target` play no part. No kind is named in core, and the
   word "project" appears nowhere in it: projects are the stations' convention
   (a `project` ref they stamp).

5. **Both reads are agent base reach.** `sessions.peers` and
   `sessions.transcript` join `AGENT_BASE_TOOLS`; the procedures enforce the
   shared ref on each call, as `stations.models` enforces its own station. The
   `sessions.peers` tool description names the refs the calling session
   carries, the way `sessions.send` names its callsign.

## Rejected alternatives

- **A roster file kept by convention.** Stations would publish who is on each
  project. It is a second copy of session state that goes stale on every move,
  archive and arrival — the shape rejected for `standingInNode` (2026-10-02) —
  and each station would rebuild it from the little it sees.
- **A core circle (group) concept.** A membership store, a group address or a
  broadcast verb would teach core a workflow idea and duplicate what refs
  already say. Refs already travel with the session; equality over them is the
  whole mechanism.
- **A grant per peer.** The stamping station already decided by stamping the
  ref; a grant would restate that decision and need repair on every move.

## Consequences

- The deletion test holds both ways: without the core reads every station
  rebuilds a stale roster; without the convention the reads mean nothing.
- Stamping a ref now carries reach: whoever carries a ref can list and read
  everyone else carrying it. Stations choose refs with that in mind; a ref
  shared by accident shares transcripts.
- An archived peer's transcript is readable until it is deleted from the
  archive: deletion removes the history with the record.
- Peers are found on one daemon. A ref shared across machines finds only the
  sessions of the daemon asked (R7).
- The grants ADR's "direct agent calls to the transcript route remain closed"
  now holds except between sessions that share a ref.

## Amendment to generic session grants

Agent base reach grows by `sessions.peers` and by `sessions.transcript` over a
session that shares a ref with the caller. Neither is grantable, and neither
admits any other target.

## Amendment, 2026-10-15: a rename names the identity revision it read

Ruling: Brian, 2026-10-15. Refs now carry reach, and several writers stamp them
on one session: Backlog's and Workers' project stamps, Workers wearing a PR, the
session namer, the spec conversation wearing its filed ticket. A rename replaces
the session's identity — `displayName`, `subtitle`, `refs` — whole from what its
writer read, so two writers renaming at once could drop each other's ref, or a
stamp could put back a title the namer had just changed.

1. **The identity has a revision.** Every session record carries
   `identityRevision`, starting at 0 at spawn; every rename that lands advances
   it by one. Station props and the board snapshot carry it. The state-document
   rung `sessionIdentityRevisions` starts every session written before it at 0.
2. **A rename names the revision it read.** `sessions.rename` requires
   `expectedIdentityRevision`, with no default and no way around it. It is
   checked in the same durable write that applies the rename. A mismatch is
   refused with `IdentityRevisionMoved` (code `identity-revision-moved`), which
   carries the identity that stands, its revision included. This is the same
   pattern as mail's `expectedInputRevision`, kept on its own counter: input
   and identity move independently.
3. **Station code reads an identity by id.** `tend.sessions.identity(id)` is a
   read of one of the station's own sessions, which answers `identityRevision,
   displayName, subtitle, refs`. Props are a snapshot taken at activation and
   are stale by the time a writer acts, and a session the station just spawned
   is not in them at all.
4. **Writers state a change, not an identity.** In Brian's setup every rename
   goes through `lib/session-identity.ts`, over the SDK's `renameFrom`. The helper reads the identity,
   applies a pure change (wear a ref, set a name or subtitle), renames from the
   revision it read, and when it is refused applies the same change to the
   identity the refusal carries. It tries at most four times. A change that
   changes nothing does not rename.
5. **The person and agents.** The person's rename names the revision the board
   showed. Amended by Brian's ruling of 2026-10-15: when that is refused and
   the name the person changed is the one the refusal's identity still
   carries, the renderer puts the person's name on that identity and renames
   again, through the same `renameFrom` the stations use
   (`packages/tend/src/identity-revision.ts`); only when someone else renamed
   the session meanwhile is the person told, in plain words ("Someone renamed
   this session just now: <name>"), or, when others kept renaming it
   through all four tries, "Others kept renaming this session while you did,
   so your name was not put on it." The whole-identity revision check stays.
   The refusal crosses the wire whole: the error carries `moved: {sessionId,
   expected, current}` beside its code, and every client rebuilds
   `IdentityRevisionMoved` from it. Agents have no `sessions.rename`. The tool description states the
   rule for any caller that does.

Mixed versions follow the station-rename ADR: host and remote run the same
build. A remote from before this amendment refuses the new rename field, and its
snapshot lacks the revision the decoders now require.

## Amendment, 2026-10-15: a station reaches the sessions whose refs point at it

Ruling: Brian, 2026-10-15, amending decision 2 (R2). Backlog has to find
every session working on a ticket. Ticket refs point at Backlog through
`target`, but Backlog holds no session on many tickets, for example one a
builder started without a spec. Under decision 2 it could ask for none of them.

- Station code may also ask `tend.sessions.peers({kind, id})` for a ref that
  some listed session on the daemon carries, standing or archived, with that exact
  `kind` and `id` and with `target.station` naming the asking station. It
  still may ask for any ref its own sessions carry.
- Core still never reads a kind. It reads `target.station`, the field it
  already uses to open a ref. Matching between peers is unchanged: `{kind,
  id}` equality.
- Agent reach is unchanged. An agent asks only with a ref it carries, and a
  ref that points at its station grants it nothing.
- Pointing a ref at a station now hands that station reach. That station could
  already open the ref, and it is the desk the stamping station chose for it.

## Amendment, 2026-10-15: a refusal for reach carries a code

Ruling: Brian, 2026-10-15. Backlog reads a refusal from `sessions.peers` as
"nobody I may see" and leaves a note on the ticket. Any failure read that way
— a stopping daemon, a bug — turned into a Linear comment.

- `sessions.peers` and `sessions.mailAmong` refuse a ref out of the caller's
  reach with `RefOutOfReach` (code `ref-out-of-reach`), carrying the ref. The
  message is unchanged. It follows `IdentityRevisionMoved`.
- Station code treats only that code as an empty answer. Every other failure
  is a failure.
- The code crosses the wire beside the message, as `turn-not-running` and
  `running-needs-steer` do (`packages/protocol/src/session-refusals.ts`):
  every client rebuilds a refusal carrying it, an agent's tool result
  carries it as `structuredContent: {refused, code}`, and the CLI prints it
  after the sentence as `(code: ref-out-of-reach)`. The ref itself does not
  cross; only station code, inside the daemon, reads it.

## Amendment, 2026-10-16: a conversation can be spawned resting

Ruling: Brian, 2026-10-16 (projects §5.5 question 2, option b). A station
that stands a session up for later, the way Backlog stands a project's peer
up before anyone asks it, had no spawn that lands resting. It spawned the
conversation with no prompt, then rested it at once, so the program started
and stopped for nothing.

- `sessions.spawn` takes exactly one of `launch`, `conversation` or
  `resting`, as it took one of the first two. The choice is the key, with the
  same `never` halves, so there is no flag that may be left out.
  `resting` carries a conversation's details without `prompt`: a resting
  conversation has no words of its own to say.
- A `resting` spawn writes the session record as a rested conversation would
  stand (`alive: false`, its summary `exited`) and never starts its program.
  Its launch, skills and state directory are prepared and recorded as for
  any conversation, so a revive starts it fresh like any resting session.
- Mail to it, the person's words and a revive wake it as they wake any
  resting session; the spawn itself starts nothing.
