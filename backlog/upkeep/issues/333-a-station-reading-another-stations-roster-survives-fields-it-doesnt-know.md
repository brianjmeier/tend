# UPK-333 — A station reading another station's roster survives fields it doesn't know yet

ID: UPK-333
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-455 (report 270). R-450 added `RosterEntry.restedWork`. Workers reached dev-brian at 20:09:47Z on 2 Nov and began writing the field. Backlog failed its loop with "The Workers roster file is not valid Workers state." until it synced at 20:10:21Z, and PRs, last synced at 18:16Z, failed its loop at 20:11:08, 20:13:23 and 20:14:33. Each station is a separately hosted bundle with its own copy of `lib`, so a writer and the readers of one file routinely run different versions of the shape, for as long as a link is down. `exactEntry` refused any unknown field, so one new field in one entry failed every older reader's whole loop.

## What

`createForeignRoster` in `lib/worker-roster.ts` is the read of a roster the station doesn't own. It has `entries()` and nothing else. It drops unknown top-level fields of an entry, names each dropped field in one log line per field per process, and then validates what's left with `exactEntry`. The sync order in `remote-stations.ts` is unchanged.

The owner's `createWorkerRoster` stays exact for reading and writing.

Foreign reads, all moved to it:

- `stations/prs/station.ts`: the Workers roster, read for leases.
- `stations/backlog/station.ts`: the Workers roster, read for builders.
- `stations/workers/station.ts`: the PRs roster, read for database holders and arrivals (3 reads).
- `lib/profile-workers.ts`: the sibling roster, in `peers`, `peerRosters` and `peerEntries`. Upkeep's clone sweep reads it through `peers`.
- `lib/babysit.ts`: the PRs roster, in `recordedCheckout`, unless the calling station is PRs. Its own roster there stays exact.

### The old read did write

The spec expected foreign reads never to write. One did: `privateListOf.read` compacts a file over 4 MB when it reads it, publishes the result and shelves the trimmed records to the archive, whichever station is reading. Making that path lenient would have let an older reader rewrite the file without the fields it had dropped.

So that path was not made lenient. `privateListReaderOf` is a separate path with no write in it: no publish, no shelving, no `mkdir`. The only behaviour change is on a foreign roster over the limit. It used to be compacted by the reader and read on. Now the read refuses, naming the size and the limit, until the owner's next read or write compacts it.

Copies of a peer's data into a station's own roster were checked and lose nothing. `arrivingFrom` and `clonesOwnedBy` copy named fields, never a whole entry.

### What tolerance still can't cover

These still fail a reader that hasn't synced, and need a change that both versions can read, shipped before anything writes the new form:

- A required field removed or renamed.
- An existing field whose meaning changes, or whose values widen, such as a new `restedWork.stage`. A malformed known field still throws.
- A new field nested inside a known one. Only top-level fields of an entry are tolerated.
- A change to the file's envelope: `version`, or a key beside `entries`.

Tolerance is also read-only. It can't tell a reader what a dropped field meant, so a new field must be safe for older readers to ignore.

Tests: `lib/foreign-roster.test.ts`; `stations/prs/foreign-roster.test.ts`; the "doesn't know yet" tests in `stations/backlog/tend.station.test.ts` and `stations/workers/tend.station.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
