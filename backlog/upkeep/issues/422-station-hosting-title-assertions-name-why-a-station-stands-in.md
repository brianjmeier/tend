# UPK-422 — Station-hosting title assertions name why a station stands in for its failed build

ID: UPK-422
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-566. Once in 16 full runs under load ~142, "the walking skeleton > an external symlink target edit stands as the pending version" saw its station titled "workers" after the first tick instead of "Before". "workers" is the stand-in for a station whose first build or discovery failed (id `dir:workers`, titled by its folder), but the failure said only `Expected "Before", Received "workers"`, so the cause was lost. 32 full runs and 700 direct fingerprint+build runs under load never reproduced it. Ruled out: Bun's resolver caching the directory before the symlink, a concurrent-build race in discovery, a leaked clock advance from earlier tests, ctime drift from macOS provenance xattrs, and polling (`pollIntervalMs: 0`). This lands a diagnostic only, so the next occurrence names its cause.

## What

- `apps/daemon/src/test-support/station-titled.ts`: `expectFirstTitled({ writer, stationsRoot, runtime }, title)`. When the first station is not titled `title`, it fails with every station's id, title and conditions (a failed build's `reload-failing` detail carries the build error), then for each station directory its fingerprint or discovery failure and its files, symlinks shown as `name -> target`, with `(missing)` when the target is gone.
- The walking-skeleton group's first-station title assertions use it (19 sites).
- The daemon already keeps a failed first build's message on the stand-in's `reload-failing` condition, so no product change was needed.

Tests:

- `station-hosting.test.ts` "a station standing in for its failed build names the build error and the symlink it read": a symlinked `title.ts` whose target is missing builds as the stand-in; the helper's failure names `"dir:workers" is titled "workers", not "Before"`, the `reload-failing` build error, and `title.ts -> <target> (missing)`.

## Comments

- Fix: see the commit whose trailer names R-566 · UPK-422.
- Under heavy load (8 full runs at once with every core busy) other tests in this file fail only by passing the 5 s limit: carried trees, the checker's gated sessions, session lifecycle §6, a cross-directory id claim while reload is queued. That is a separate problem.
