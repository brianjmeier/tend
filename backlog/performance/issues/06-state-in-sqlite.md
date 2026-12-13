# PERF-06 — Keep the daemon's state in SQLite

ID: PERF-06
Status: done
Type: task
Created: 2026-12-09
Project: performance
Landed: eea94bf5e5
Spec: [Performance direction and stack evaluation](../spec.md)
Related: [PERF-02](02-persistence-growth.md)

## Problem

The daemon kept its state as a hand-built document: one file per part, named
by its hash, and an index (`state.json`) rewritten whole on every commit, with
three older generations beside it. On the installed Mac the index was 407 KB
over 2,945 parts, commits ran at about 4.8 a second, the disk took about
2 MB/s, and the last start spent 5,411 ms of 7,254 ms reading state.

## What changed

Branch `claude/daemon-state-sqlite-927547`.

- `packages/world` has a new seam, `Databases.open(path) => Database`, with a
  real adapter on `bun:sqlite` files and a fake on in-memory SQLite whose bytes
  live in the fake's files. One contract suite runs on both.
- `apps/daemon/src/state/store.ts` owns the schema and every query, typed with
  Kysely used only as a compiler: `part(key, value)` and a one-row
  `document(revision, build)`. The schema version is `PRAGMA user_version`.
- The writer keeps the whole document in memory as the read model, so
  `writer.doc()` and every caller stay as they were. A commit is one
  transaction: upsert the changed parts, delete the removed ones, set the
  revision.
- `state/old.ts` is the old reader, kept only to import.

## Decisions, each with what was passed over

| Decision | Passed over | Why |
| --- | --- | --- |
| The in-memory document stays the read model; SQLite is the write path and the start-up read. | Reading parts from SQLite on demand. | Every caller reads synchronously (`doc().part`, `storeOver`); changing that would touch the whole daemon for no measured gain. |
| Commits asked in one turn of the event loop land in one transaction, and the revision counts landings. | One transaction per commit; a writer thread. | `bun:sqlite` is synchronous, so a landing runs on the main thread from start to end; nothing can queue *during* it, and a turn's worth of commits is the batch that exists. A thread would add a second copy of the document and a message hop for about 2% of the main thread. |
| Each commit resolves with its landing's document; watchers hear once per landing. | A revision per commit inside a batch. | No code outside `state/` reads `doc.revision`; one revision per transaction is what is on disk. |
| A part is written only when its JSON text differs from what is held. | Hashing parts, as before. | The text comparison needs no second copy of each part, and SQLite makes an unchanged write cheap anyway; the hash only served file names. |
| A change that throws refuses its own commit and leaves none of its parts, even when it throws part way through its entries; a transaction that fails refuses every commit in its landing and leaves the last revision, in memory and on disk. | Refusing the whole batch for one bad change; letting a half-read change land what it read. | Matches what each caller could see before: its commit alone was refused, whole. |
| A watcher that throws refuses the commits of the landing it heard, after every watcher has heard it; the landing stays and the writer goes on. | Resolving the commits and losing the throw; letting the throw escape the batch. | The old writer refused the commit whose write woke a throwing watcher. Escaping the batch left every commit in it unanswered and stopped the daemon. |
| Kysely, as a compile-only builder with its own small dialect. | `bun:sqlite` generics; Kysely's `SqliteDialect`. | `bun:sqlite`'s row type is an unchecked generic. Kysely's dialect expects the better-sqlite3 driver shape; compiling to `{ sql, parameters }` and running it through the seam needs no driver. |
| `journal_mode = wal`, `synchronous = full`, `fullfsync = 1`. | `normal`; `full` alone. | The owner chose it on 2026-12-09. On the Mac a commit resolved is on the drive itself, which the old store never promised there. On Linux `fullfsync` does nothing, and a commit resolved has had `fdatasync`: as far as the device honours the cache flush the kernel sends with it (see below). |
| `journal_size_limit` of 1 MiB (`WAL_KEPT_BYTES` in `store.ts`). | SQLite's own default. | That default differs by build: 32 KB in the SQLite Bun opened on the Mac; on the devbox the WAL stayed at its 4 MB high-water mark, so its build keeps no bound. A named bound is the same everywhere, and holds one 145 KB landing without growing the file back. |
| The `Databases` adapter makes every database file it opens or copies 0600 in a 0700 folder, so `-wal` and `-shm` take the same mode; a copy goes only where nothing is. | Callers writing an empty private file before each open or copy. | The old store was private; the new one stays private, and the rule has one owner instead of five call sites. |
| `prepare` snapshots a live database with `VACUUM INTO`, never a file copy, through the state module's `copiedState`. | Copying `state.db`, `-wal` and `-shm`; prepare knowing the lock and the database's files itself. | Copying a live WAL database file by file can capture a torn pair; the state module owns which files are the database. |
| Moving the database's files (set-aside, rollback) is one state step, `moveDatabase`, that undoes its own moves if one fails. | Rollback listing and renaming the files itself. | One owner for the file set; rollback no longer names a file. |
| `state/store.ts` is named for what it holds, the stored form of the document. | `sql.ts`. | A module is named for its role, not for how it does it today. |
| The state tests assert what a caller sees (revisions, watchers, what reopens), not which SQL ran; a failing landing is injected at the database edge. | Counting statements and landings. | Write volume is the benchmark's claim, below; a test that counts statements breaks for no change a caller could see. |
| `document` is a one-row table with no key, made once with the schema; a database without its row is unreadable. The import is one ordinary landing into a new file. | A checked `only = 1` key; reading a missing row as revision 0; a separate replace-all for the import. | Only `made` inserts the row, so the key guarded nothing, and a default turned a damaged file into a fresh one. The import's file is new, so a replace-all had nothing to replace. |
| The start-up read is ordered by key, as the old index listed its parts. | The table's own order. | Whatever lists parts keeps the order it had; the key is the primary key, so the order costs nothing. |
| Tests that named a window the old store's slow write opened ("words that arrive while the state document is still writing", "a start over while the conversation its program named is still being written", "words sent while the move is decided", "placed while another starts") now hold commits at the `Writer` seam for that window. Tests that read the revision while a Tendy's own turn was still landing wait for it to rest, or start it with no brief. | Slowing every commit in those benches. | A landing now ends in the turn it was asked in, so those windows no longer open at the store in a running daemon; a hold at the seam keeps what each test checks without making every other test in the file slower. A uniform delay broke tests that leaned on the old timing the other way. |
| A peer test that asserted the far machine still showed Home on the near one now asserts only that the far machine took no Home. | Keeping the old assertion. | The far machine forgets Home once the near daemon stops; on the old code too that view is gone within 100 ms, and the test passed only because its request came first. |

## The old behaviours, one by one

| Behaviour | Now | How |
| --- | --- | --- |
| The writer lock (`writer.lock`, holder line) | Kept | Unchanged; two processes on one folder are tested on real files. |
| The `build` that wrote the state | Kept | A column of `document`; every landing names the writer's build. |
| A newer state version refused | Kept | `PRAGMA user_version` above 1 is refused, file untouched. |
| Set-aside of what does not read | Kept | `state.db`, `-wal`, `-shm` go into `aside-<stamp>/`, made private. |
| The before-slot a newer build keeps | Kept | `before-<build>/state.db`, made by `VACUUM INTO` into a landing folder then renamed; one slot stands. |
| Falling back to a kept slot | Kept | An unreadable or missing database falls back to the newest slot that reads, else empty. |
| "Missing" (no state, though a slot shows there was) | Kept | Same words. A missing `state.db` falls back to a SQLite before-slot ahead of importing the document before SQLite, as the slot is the newer of the two; a pre-SQLite slot (`before-<build>/state.json`) is no SQLite slot. |
| A `-wal` or `-shm` without its `state.db` | New | Set aside with the folder's other leftovers before the start goes on, so SQLite never replays a dead journal onto a database made new. |
| The folder entry of a database made new or copied in | New | The start flushes the state folder before it answers, so a power cut cannot lose a database whose commits had resolved. |
| Content-addressed part files and the rewritten index | Replaced | By transactions. The orphan sweep goes with them. |
| Three kept generations (`state.json.1`–`.3`) | Dropped | SQLite's commit is atomic; see the owner's choice on a second copy. |
| `generations()` and `restore()` | Dropped | Neither had a production caller. |
| `bun run rollback:local` | Replaced | Moves `state.db*` aside as `rolled-back-<build>/` and the slot's database into place with the state module's `moveDatabase`, moving the first set back if the second fails. A slot from before SQLite is refused with the way back by hand. |
| `--prepare` | Replaced | The state module's `copiedState` copies the folder past the lock and the database files, then snapshots the database. |
| `apps/helper` start/stop | Kept | Read only the lock path. |
| `apps/pack`, `apps/channel` | Untouched | Neither reads the state folder. |

## Migration

On the first start with no `state.db` and an old document present, the old
reader brings in `state.json`, or the newest of `.1`–`.3` that reads whole,
into `state.db.importing`, closes it, renames it into place and flushes the
folder, so an import cut short is made again on the next start. The old files
stay as they were, and the start logs one line:

> Brought state.json (revision R, N parts) into …/state.db; the old files stay beside it, untouched, as the backup.

An old document none of whose generations read is reported, left in place,
and the state starts empty. The imported database names the importing build,
so no before-slot is made at migration; a before-slot from before SQLite stays
until the next upgrade keeps a SQLite one.

### Going back to a build before SQLite, by hand

`rollback:local` refuses it. By hand: quit Tend; move `state.db`, `state.db-wal`
and `state.db-shm` out of the state folder; put the previous app back. That app
reads `state.json` as it was when the database was made: everything done since
is not in it. Moving the three `state.db` files out and starting the new build
again makes it import that same old `state.json`, and its log line says so,
unless a SQLite before-slot stands: then that slot boots instead. A `-wal` or
`-shm` left without its `state.db` is set aside before anything else, so a dead
database's journal is never replayed onto a new one.

## For the owner to choose

### `synchronous` under WAL: FULL or NORMAL

- **FULL.** Each landing waits for the WAL to reach the disk. A power
  cut or kernel panic loses nothing that resolved; a commit resolved means it
  is on disk, as with the old store's `fsync` per commit.
- **NORMAL.** The WAL is synced only at checkpoints (about every 1,000 pages).
  The database never corrupts, but a power cut or panic can lose the landings
  since the last checkpoint: seconds to a minute of work at today's rate,
  already reported as done. A daemon crash or kill loses nothing in either.

On macOS neither store asks the drive to empty its own cache: the old store's
`datasync` and SQLite's FULL both call plain `fsync`, which the Mac does not
carry past the drive's write cache (that takes `F_FULLFSYNC`). FULL therefore
keeps exactly the old promise, no more. A third choice closes that gap:

- **FULL with `fullfsync = 1` (chosen by the owner on 2026-12-09, shipped).**
  On the Mac each landing waits for the drive itself, and a power cut loses
  nothing that resolved. `fullfsync` is a macOS call (`F_FULLFSYNC`); on Linux
  it does nothing, and FULL alone decides: each landing waits for
  `fdatasync`, with which the kernel asks the device to empty its write cache
  (ext4 and xfs do so by default). A device or virtual disk that ignores that
  request, as some VM and cloud disks are set up to, keeps a resolved landing
  no further than the host, and a power cut there can lose it.

| On the scratch state | NORMAL | FULL | FULL + `fullfsync` (shipped) |
| --- | --- | --- | --- |
| Small commit, median / p95 | 0.07 / 0.15 ms | 0.14 / 0.27 ms | 0.78 / 1.75 ms |
| 145 KB commit, median / p95 | 0.43 / 2.29 ms | 0.56 / 2.37 ms | 1.50 / 4.31 ms |

At about 4.8 commits a second, even the slowest column spends under 1% of a
second waiting on the disk. That wait is now on the main thread: `bun:sqlite`
is synchronous, where the old store's `datasync` ran on the thread pool. With
`fullfsync` it is about 4 ms of main thread a second at today's rate.

### A second copy of the database

The three generations guarded against a torn document. SQLite's commit cannot
tear, but a damaged file (disk fault, a bug, a hand edit) still can be lost.

- **None (shipped).** An unreadable database is set aside and the start falls
  back to the before-slot, which exists only after an upgrade, else empty.
- **A copy at each start.** `VACUUM INTO state.db.copy` before the writer opens;
  the fallback order becomes copy, before-slot, empty. On the scratch state a copy took 28–36 ms and
  writes the whole 16 MB again at every start.
- **A copy on a timer** (say hourly), owned by a scope. Bounds loss to the
  period at the same cost per copy, and adds a background owner.

## Numbers

Scratch state of 2,945 parts, about 15 MB, the installed Mac's shape:
2,875 parts of 1.6 KB and 70 of 145 KB. One Mac, warm file cache, each store
in a fresh temporary folder (`.cache/state-bench.ts` on the branch, not
committed). Old is the store at `23a82cfa2f`; new is FULL without
`fullfsync`, the old store's own promise; the table above gives the cost of
`fullfsync` (a small commit 0.78 ms median, start-up 12 ms).

| | Old | SQLite | |
| --- | --- | --- | --- |
| Start-up read, median of 7 | 424 ms (203–537) | 10.3 ms (9–17) | about 40× faster |
| Small commit, median / p95 | 5.31 / 15.29 ms | 0.14 / 0.27 ms | |
| 145 KB commit, median / p95 | 5.44 / 18.58 ms | 0.56 / 2.37 ms | |
| Bytes written per small commit | 241,916 (part file + whole index) | 8,240 (WAL) | about 29× less |
| Bytes written per 145 KB commit | 385,317 | 160,682 | |
| Synced writes per commit | 2 | 1 | |
| 20 commits asked in one turn | 139 ms, 20 revisions | 2.6 ms, 1 landing | |
| On disk | 15.8 MB | 16.3 MB | +3.5% |

What this means at the installed Mac's rate of about 4.8 commits a second:
the writes for small parts fall from about 1.2 MB/s in this bench (2 MB/s
measured on the Mac, whose index was larger) to about 40 KB/s into the WAL,
roughly doubled when checkpoints copy those pages into the database. The
installed start spent 5,411 ms reading state under load and a cold cache;
this bench cannot reproduce those conditions, so it promises the ratio, not
that number.

What it does not claim: a CPU win. The write path was about 2% of the main
thread, and the gain is less disk traffic, shorter write latency and a
faster start. Code: the store itself is a little smaller (378 lines added in
`index.ts`, `store.ts` and `paths.ts` against 402 removed with `disk.ts`; the
generations, the orphan sweep and the hashed file names are gone), and the
tests are 283 lines shorter. The change as a whole adds about 330 lines of
production code: the database seam in `packages/world` with its contract
suite, and the old reader (`old.ts`, 99 lines), kept only for the import and
removable once no install still holds a `state.json` from before SQLite.

## Comments

2026-12-09 — Built on the branch above; not landed, no install built.

2026-12-09 — The owner chose FULL with `fullfsync` and will run the build for
a while; once it holds, the old reader (`old.ts`), the import and rollback's
refusal of a slot from before SQLite go. The owner is the only user, so no install
needs bringing across.

2026-12-13 — From a read-only copy of the devbox state (14.2 MB in 4,259
parts, about 19 landings a second), on branch `claude/state-landing-named-wf`:

- A landing is named in the blocked-beat and busy-minute lines as "the state
  landing", with its time. The composition root hands the writer a
  `Databases` whose transactions run inside `diagnostics.held`
  (`namedLandings`); the writer's interface is unchanged.
- The WAL is cut back to `WAL_KEPT_BYTES` (1 MiB) after each checkpoint.
- What each landing costs on the main thread, measured on the Mac against a
  state of that shape (one landing on disk with `fullfsync`: about 1 ms
  median):

| Where | Cost | Done |
| --- | --- | --- |
| Sorting every key again on the first `keys()` of each new document | 183 µs | Fixed: a landing that adds or removes no key hands on the last sorted list; one that does merges into it. A landing of one part with a watcher reading keys went from 1,339 to 1,037 µs median. |
| `new Map(held.values)` over 4,259 parts | 8.5 µs median, 44 µs p95 | Left: under 1% of a landing. |
| `JSON.stringify` of the value a part held, to compare | 0.8 µs for 1.6 KB, 35–47 µs for 64–107 KB | Left: it costs no more than stringifying the new value, which the write needs anyway. |
| Kysely compiling each statement | 4.2 µs an upsert, 0.8 µs the revision | Left: under 1% of a landing; `bun:sqlite` already caches the prepared statement by its text. |
| The `runtime/calls` tail trimmed by stringifying the whole tail once per call dropped | 260–400 µs a recorded call at the 64 KB cap | Fixed: each call is sized once and the trim is one pass; 13–47 µs a recorded call. |
