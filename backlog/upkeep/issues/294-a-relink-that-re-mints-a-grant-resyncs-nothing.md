# UPK-294 — An unchanged station never re-syncs after a relink, even when the publication grant is re-minted

ID: UPK-294
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-413 (report 245), follow-up from UPK-290. After the Mac relinked to the devbox, every station still did one slow sync (`Synced station "X" … 0 bytes in 798–14763 ms` ×7). The publication relay can reconcile and drop issued grants on a relink, so `issuePublication` mints a new ordinal. `assertedKeyOf` in `apps/daemon/src/machines/remote-stations.ts` hashed the publication grant into the "already asserted" key, so the new ordinal defeated UPK-290's fast path and each station took the full re-activation path.

## What

- The "already asserted on this remote" key is the station's shipped input and transfer digest, held against the remote daemon instance. The grant is tracked beside it, not in it.
- When only the grant changed on the same daemon instance, the coordinator sends one `host.activate` carrying the new grant over the client it already holds. It sends no files, no source, takes no new deployment and logs no sync. If that refresh fails, the station falls through to today's full path.
- A new daemon instance, or a changed station, syncs as before.

Tests (`remote-stations.test.ts`): a relink that re-mints the grant on the same daemon sends exactly one grant-carrying `host.activate` and no sync; a relink to a new daemon instance activates again; a changed station with a re-minted grant syncs once. UPK-290's redial tests stay green.

## Comments

Landed in the commit carrying `Upkeep: R-413 · UPK-294`. No station code changed, so nothing syncs to the live setup; the daemon change reaches Brian on install.
