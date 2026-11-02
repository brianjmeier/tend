# UPK-320 — Rosters move archived Workers out to their archive file, so the PRs station never stops on a full roster

ID: UPK-320
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-439 (report 257), joined by R-441, R-442 and R-443. On the devbox, every PRs pass failed with "…/prs/roster.json is 4197480 bytes; the limit is 4194304 bytes". The roster held 2,044 entries, 1,968 of them archived. When the roster was written (`createRosterFile`, `withTrimmedGoals` in `examples/stations/brian/lib/worker-roster.ts`), an archived entry only had its goal cut. Its rested, recipe, workspace, named and origin fields stayed, so the file grew with every Worker. Read recovery in `lib/private-list.ts` only trimmed goals, so it could not get under the limit, and the station failed every pass. Workers reads the PRs roster to find database holders, so `actions.workers.database` and `releaseDatabase` threw too, and Pantry refused every database request.

## What

- `lib/roster-compaction.ts` compacts the roster on every write, using the injected clock (`RosterUpkeep.now`):
  - An archived entry moves whole to `<name>.archived.jsonl` (as an `{slot, sessionId, entry}` line) once it is 7 days old and nothing holds it. Something holds it when its clone is kept (`cloneRetention`), it owes or is answering mail, or a remaining entry names it as supervisor, `retryOf` or an inherited clone.
  - An archived entry inside the window loses only fields no reader of archived entries uses. `rested` goes, and `recipe` is cut to its workspace, refs and workflow. A station origin's goal is cut to its first line, like the goal. The originals go to a `{slot, sessionId, fields}` line.
- Its age is read from `archivedAt`, a new field. The roster stamps it when it first sees an entry become archived. Older entries are stamped from their latest stamp (leaving, clone retention, outcome, done, ended, rested, launch failure, created). Restoring a Worker clears it.
- `WorkerRoster.archivedOf(id)` rebuilds a moved entry from the archive by slot or session. `archivedGoalOf` reads the moved entry's goal as a fallback. The Workers lookup by id (`worker-recovery.ts` `located`, behind inspect, logs and wait) falls back to it.
- `privateListOf` takes a required `warn`. When a list over the limit compacts under it on read, it writes the file back atomically, logs once and reads on. When a written list passes 75% of its 4 MiB limit, it warns once, naming its three biggest fields. Rosters warn through `rosterUpkeepOf(now, station)` from each station's own clock.
- Whichever station reads an over-limit roster first heals it. It only writes while the file is over the limit, when no owner can write it either. The write is an atomic rename, and a second healer only appends duplicate archive lines, which lookups resolve by taking the last.
- Workers finds a database holder in its own roster first (`holderOf` in `stations/workers/station.ts`). When the PRs roster cannot be read, a Workers session is still served and the reason is logged. A PRs session is refused with the file's own error. `liveHolders` and `finishedHolders` still fail on an unreadable PRs roster, so no lease is released while that authority is unknown.
- R-443: `actions.prs.leases` answered a raw "JSON Parse error: Unrecognized token ' '". This was not a read racing a roster write. Roster writes were already temp file, fsync and rename, and roster reads already turn a parse failure into the roster's shape error. Bun gives that message for NUL bytes, which is what a file looks like when its size outlived its data, not a cut-off JSON text (that reads as "Unexpected EOF"). The lease reads (`stations/prs/lease-io.ts`: lease book, keeper book, push log, project feed) parsed their files raw. They now refuse naming the file and saying to move it aside. The feed is appended without fsync, the likeliest file to hold NULs after a crash; that is left as it is. `actions.workers.done` failed on the roster size and heals with the roster.
- Changed from the spec: workspace and named stay on archived entries inside the window. Clone reclaim (`worker-lifecycle.ts` stale disposals, `session-retirement.ts` `hasReclaimedClone`) and the lead's about-line (`workerAboutOf`, `named.ticket`) read them, and together they are under 400 bytes an entry. Leases and PR monitors are not checked: a lease lets go of an archived holder on its own ("holder archived"), and monitors run only for live Workers.

Tests: `lib/roster-retention.test.ts` covers 2,000 old archived entries plus 76 live ones compacting under 1 MiB with the live ones untouched; moved entries found by slot and by session; a young entry keeping its slot, PR, refs and workspace; held entries staying; an entry archived today kept a week; an over-limit file compacting on read; and the 75% warning firing once. `lib/worker-delegation.test.ts` covers reading a moved Worker's logs by slot. `stations/workers/tend.station.test.ts` covers a Workers database lease succeeding while the PRs roster is over the limit. `stations/prs/lease-io.test.ts` covers NUL-filled lease files refused by name. The existing roster suites stay green.

Size: reload.

## Comments

- Landed in 84201b4 (the commit that adds this ticket). The R-443 lease-file errors landed in the commit after it.
