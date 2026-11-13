# UPK-451 — View sheets scan in linear time, outlive a restart on disk, and rebuild in named slices

ID: UPK-451
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-624 (report 324). On alpha.252 the devbox still blocked its main thread 25 times over 200 ms in its first minute, up to 890 ms. The hottest frames mapped to `apps/daemon/src/stations/station-view-styles.ts`, and every station paid that cost on every start-up:

- `carriesDeclarationDelimiter` ran `/(?:^|[^\w-])url$/i` on `token.slice(0, index)` at each `(`, which is quadratic in the token's length.
- `tailwindCandidatesFrom` ran both declaration checks before `!candidates.has(token)`, so every repeat of a common word paid the full cost.
- The sheet cache lived only in memory. After a restart every station's sheet was scanned, compiled and sorted again in one synchronous run. On the brian setup that is about 5 MB of station and lib source per station, and about 250 ms of scanning each.

## What

- `carriesDeclarationDelimiter` checks the three characters before `(` and the character before them in place. It is linear in the token's length and gives the same answers as before.
- The candidate scan checks first whether it has already seen a token, accepted or refused, and only then runs the declaration tests.
- `openViewSheets` holds the memory cache plus a disk shelf at `<state>/view-sheets/`. Sheets are keyed by the content fingerprint and the build id. A restart with unchanged station code reads `{css, hash}` from the shelf without compiling. A damaged entry is rebuilt. Hosting prunes entries left unused after its first live pass.
- A rebuild runs as one `mainThread.sliced` call, under the phase `the view sheet of "<station>"`. Its steps are each file's scan, then the sort, the Tailwind build, the token strip and the fault check. It yields between slices, so any remaining cost is named.
- The captured-source build runs in the discovery worker and keeps the memory-only cache.

## Comments

- Tests in `station-view-styles.test.ts`:
  - The old delimiter and candidate scans are kept as oracles, and the new code matches them on fixed cases and on every station and kit source.
  - A 20,000-character token costs less than 30× a 2,000-character one. The old code took about 60×.
  - The cache tests cover a restart with no compile, a changed file that rebuilds, a damaged entry, and pruning.
  - A devbox-shaped run builds every brian station with its whole lib. No event-loop gap reaches 200 ms, and the rebuild is named and yields.
- Commit: see the commit carrying `Upkeep: R-624 · UPK-451`.
