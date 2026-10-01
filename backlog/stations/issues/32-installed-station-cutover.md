# ST-32 — Cut over the installed stations with a proved rollback

ID: ST-32
Status: ready-for-agent
Type: task
Created: 2026-09-26
Spec: [Stations](../spec.md)
Blocked by: [ST-29](29-authored-station-source.md), [ST-31](31-versioned-station-state-and-wire.md)

## Problem

Brian's daily driver and `ai-sharing` authored source include symlinked
station directories, running and resting Workers, and a remote daemon.
An update cannot depend on a quiet remote: Brian chose prompt, forced
cutovers even if a current turn must be interrupted. A code-only migration is
not proof that the installed app and remote machine can reopen their state.

## Outcome

An operator can update host and remote, migrate authored sources, verify the
installed stations, and recover exactly from a failed step.

## Acceptance criteria

- [ ] Write an ordered dry-run/preflight that identifies exact build/source
  hashes, each source root and symlink target, state versions, machines,
  ownership, active sessions and pending work without printing credentials or
  conversation contents. A failed preflight mutates nothing.
- [ ] Make private, checked backups of local/remote state and authored source
  before stopping either daemon or changing a path. Record how to restore the
  old matching binary and state; a newer-schema file must never be opened by
  an older build as though compatible.
- [ ] Exercise the stop/hold/update/restart sequence on disposable state first,
  then the real host and remote under the user's existing update authorization.
  The sequence cannot wait indefinitely for quiet, cannot replay a prompt, and
  reports any interrupted active turn accurately.
- [ ] Migrate only approved `ai-sharing` station sources, keep unrelated local
  edits, and keep the unfinished Day source out until Brian separately
  authorizes it. A source conflict is surfaced for human resolution.
- [ ] Compare pre/post inventories: IDs, live/archive location, transcripts,
  mail, requests, source fingerprints, active program and remote ownership;
  prove desktop and phone can reach the same station and Workers can revive.
- [ ] Test failure injection at each commit point and document roll-forward
  or rollback. Do not delete the backup until the release is observed healthy.

## Comments

2026-09-26 — This ticket owns the operational cutover, not permission to
perform it from a speculative PR. Brian has authorized prompt forced updates
and a backup-backed installation in the current session.

2026-09-30 — The code side is ready (ADR 2026-09-30). This ticket stays Brian's: moving `~/.config/tend/contexts`, mirroring `examples/stations/brian` into ai-sharing (written stations must adopt the renamed data shapes), and installing the build.

2026-09-30 — Two facts from the #447 review for the install order. The live
setup's `lib/babysit.ts` (`openedBy`, and the withdraw check near line 204)
reads a request's sender as `{ kind: "context", contextId }`; under the
rename build it never matches and the babysit queue stalls without an error.
`examples/stations/brian` already reads `{ kind: "station", stationId }`.
And the boot-time layout migration has no inverse, so the pre-install backup
of the whole state directory (host and remote) is the only way back to an
older alpha.
