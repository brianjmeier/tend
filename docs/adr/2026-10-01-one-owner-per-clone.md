# One owner per clone; a handover moves it

Date: 2026-10-01

## Decision

A clone has exactly one owner record at a time. A handover moves
ownership; nothing ever shares a clone. This follows the session-end
ruling of 2026-09-30 (archive and delete are the only ends of a Worker;
a clone lives as long as its session) and Brian's three answers of
2026-10-01.

1. **The owner moves with the session, in core.** When a session moves to
   a station that declares a `sessionLifecycle` section, that station
   becomes its lifecycle owner: archive, delete and restore reach its
   hooks. A move to a station that declares none (a Workers workflow node)
   keeps the owner, because a station with no hooks could not release what
   the session holds. Core learns no PR or Worker concept.
2. **After a babysit handover, the Worker leaves Workers.** The session and
   its clone belong to PRs and appear only on the PRs page. Workers' roster
   drops the entry without archiving it.
3. **Migration: the receiver's record wins.** An existing babysat session
   (a Workers `isolated` record and a PRs `shared` record of the same
   session) settles to one owner: PRs' record takes the clone over, naming
   where it lives, the session's lifecycle owner is PRs, and the Workers
   record is dropped.

## How

**Core.** `moveSession` records the destination as `lifecycleOwner` when
the destination declares the section. Archive, delete, clear-all and
restore resolve the owner as *the station the session stands in when that
station declares the section, else the recorded owner*. That one rule is
also the migration of the state: a session moved before this change still
carries its old recorded owner, and it now reaches the declaring station
it stands in. No new verb, no wire change, no state rung: the field
already existed, and both changes stay inside `session-host.ts`. An
explicit SDK verb was weighed and rejected. It would have added a verb, a
grant and a wire shape so that stations could do on purpose what a move
should always mean, and every handover would have had to remember it.

**Lib.** `lib/clone-transfer.ts` is the transfer seam. A record owns the
clone it provisioned under its own station's managed namespace
(`isolated`), or one it took over: the new `inherited` workspace names the
managed namespace and slot the clone lives under, so the new owner
disposes of it where it stands (`workspacesAt`). `takingOver`,
`handingOver` and `clonesOwnedBy` are the moves. `settleHandovers` is one
roster's idempotent half of a handover between it and a peer roster: a
live record working in a peer's clone by the same session takes it over,
and a record whose clone a peer took over leaves the roster. Run on each
side in either order, it settles a handover. Run again, it changes
nothing. Each Workers-family station runs it once a pass against its
peer. It carries a live handover and the migration of existing data
alike.

**Babysit.** The handoff carries the Worker's clone (`clones`). PRs'
`registerBabysitter` takes it over, and Workers' next pass drops its
record. A handoff written before handoffs carried clones arrives without
one, and the next settle pass takes the clone over.

**Disposal.** `lib/clone-disposal.ts` acts on the clone a record owns,
wherever it lives. Services follow the clone. What goes:
`heldElsewhere`/`checkoutsHeldBy`, `cloneInUseOf` and its cross-record
counting, `CLONE_RETENTION.heldElsewhere`, and the held checks in the
archive and delete paths. What stays: the "own session is back on the
board" guard, which keeps a restored Worker's clone from a cleanup retry.
It lives in `reconcileCleanup` as `isOnBoard`, the only caller left, so
`clone-in-use.ts` is gone.

## Consequences

- Archive is refused while the owner is down. A session standing in a
  station that is not running cannot be archived until that station
  returns. This is §6's existing fail-closed rule, now meeting the moved
  owner too. Once the station is back, archive succeeds and its hook
  releases what the session holds.
- A station that keeps per-session resources hands them over when a
  session moves away. The `delivery-workflow` example does this through
  the existing station-request seam: after a successful move, the source
  opens a `delivery-resources` request carrying the session's resource
  files, the destination takes them into its own state and settles, and
  the source removes its copy. Core learns no resource concept.

- PRs disposes of a babysitter's clone under Workers' managed root. The
  namespaces stay separate on disk, and ownership says who may reclaim.
- Fresh (#449) moves the old Worker's clone to the new Worker through the
  same seam before the old one is archived, so an archive never meets a
  clone another record works in.
- The core change ships in an alpha before the setup mirror. A mirrored
  copy of `lib/babysit.ts` elsewhere needs the same change.
