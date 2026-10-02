# ST-35 — Load records from a stations root that moved never stop the daemon

ID: ST-35
Status: done
Type: bug
Created: 2026-10-02
Spec: [Stations](../spec.md)

## Problem

Every station load keeps a record under the app state's `station-loads/`,
bound to the stations root it was admitted under. When that root stops being
the configured one (the `contexts/` → `stations/` cutover, or Brian picking
another directory in Settings), the next boot refused to start at all: "The
station load admission authority is invalid" from `station-load.ts`
`validateAdmission`, which treated a record for another root as a broken
record. The live install holds three: two `replacement-completed` and one
admitted on 2026-09-18 that never progressed. The cutover tool
([ST-32](32-installed-station-cutover.md)) worked around it by moving them
aside.

## Decision

The load service owns this, at boot, where it restores its inventory.

- A record's own integrity (request ID, folder, scope, source, operations,
  origin) still stops the service when broken: that is corruption, not
  history.
- A record whose destination root is not the configured stations root (another
  path, or the same path naming a different directory) is out of reach. Its
  journal stays on disk exactly as it was and is never opened, so nothing in
  it can act on a root Tend no longer serves.
  - Finished (`completed`, `replacement-completed`, `replacement-rejected`):
    history. Nothing is written.
  - Anything else (admitted and never progressed, or stopped mid-publication):
    abandoned. The folder gains `abandoned.json`
    `{ version, requestId, phase, reason }` (owner-only), naming the root it
    was admitted under, the current root and that it never completed.
    Abandonment is permanent: if the old root is configured again, the record
    stays abandoned rather than resuming a publication from weeks ago.
- A retry of either request ID is refused in words ("… is history." / "…
  was abandoned: <reason>."), never re-admitted under the same folder.
- Retired records still count toward the 64-record inventory (they are
  folders on disk) but not toward the admission byte budgets. Clearing them
  stays a person's act.

The journal summary now carries each request's phase, so the service decides
without opening a journal bound to another root.

The cutover tool keeps its move-aside step: Brian runs the cutover against
the build already installed, which still refuses these records. Once a build
with this fix is installed, the step is redundant but harmless, and a later
cutover tool can drop it.

## Acceptance

- [x] `station-load.test.ts` "load records bound to a stations root that is no
  longer configured…": a completed create, a completed replacement and an
  admitted-never-progressed load under one root; the root moves; the daemon
  starts, the live station runs its replacement, both completed requests are
  refused as history, the stuck one is recorded abandoned with its reason,
  every journal is still on disk, a new load succeeds, and a second restart
  keeps the abandonment record unchanged.

## Comments

2026-10-02 — Fixed in `apps/daemon/src/stations/station-load.ts` and
`station-source-journal.ts` (summary phase).
