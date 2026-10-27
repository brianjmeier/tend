# UPK-120 — Each build carries its station types and installs them when it starts, so the station sync checks against what is running

ID: UPK-120
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-174 (report 78). sync-setup type-checked synced station code against the setup tree's own `types/`, which nothing refreshed on install: on 26 Oct they were still alpha.129 under alpha.152, so every install-size fix was refused at its station sync (R-162 was held for it) until someone ran Tend's `install-types` and the setup's `scripts/install-runtime-types.ts` by hand. The compiled daemon never installed types: `stationTypesInstallSkipReason` (`apps/daemon/src/stations/install-station-types-plan.ts`) skips whenever the Tend repository is not on disk, which is always so for an installed build, and `VENDORED_TYPE_PACKAGES` left out Bun's types.

## What

- The build carries the station types. `tooling/build/build-sidecar.ts` (run by `install:local` and the release build) emits the served SDK declarations and the vendored type packages, now including `bun-types` (and `bun` in the editor tsconfig's `types`), into `tend-station-sources/station-types/` in the app bundle, stamped with the build id.
- The daemon installs them on start. When `<config>/types/.installed-by` differs from its build, `installPackagedStationTypes` copies the packaged types and tsconfig from the bundle (staged, then renamed into place) and logs `Station types installed at <dir> for <build>.`; a bundle carrying another build's types is refused by both names. The dev-checkout path is unchanged.
- The daemon answers `stations.types` (`{directory, tsconfig, build}`), a read every agent reaches, and the station SDK has `tend.stations.types()`.
- sync-setup asks the running daemon (`tend call stations.types`), type-checks against that directory (the stage tsconfig's `paths` and `typeRoots` point there; the setup's own `@ui/*` stays its own), and refuses, naming both builds, when the stamp lags the running build. A daemon too old to answer is checked as before, against the setup's `types/`, and the sync says so.
- The README says the setup's `scripts/install-runtime-types.ts` can go.

## Comments

- Landed in the commit that adds this ticket.
