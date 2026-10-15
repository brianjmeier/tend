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
