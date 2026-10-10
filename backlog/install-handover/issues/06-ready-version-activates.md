# IH-06 — A station version that builds activates on its own (S6)

ID: IH-06
Status: done
Type: task
Created: 2026-10-08
Priority: high — Brian's decision 1
Blocked by: IH-04c (shares `station-hosting.ts`), IH-05 (shares `remote-stations.ts`), IH-04d (shares `SettingsPage.tsx`)
Spec: [install-handover](../spec.md) §2.7, §5 item 1

## Why

Every source edit waits for a press today: `readyToRun`
(`apps/daemon/src/stations/station-hosting.ts:1454-1461`) runs a ready
version only when nothing is active or it is the reload target; the station
wears `pendingVersion` (`:1633-1637`) until `host.reload` (`:3705-3780`,
user-only, Settings › Stations › Reload). The remote owner activates only
when the host has nothing active or a receipt to recover
(`remote-stations.ts:1573-1603`). REL-06 added a self-reload only for a
*failing* running version (`:2182-2210`). A view-build failure with a
standing activation sets `state.viewFailed`, records a failed view entry and
never sets `state.ready` (`:2495-2516`), narrated at `:1584-1585` — a
version that silently never activates. `commit()` retires the current
activation before installing the next (`:766-771`), so an action in flight
gets `retiredActivationError` (`station-activation.ts:55`), and
`pruneViewHistory` keeps only the activation/restored/ready fingerprints
(`:1375-1382`), so an open desk's view URL can 404 during a swap. Brian
decided: a version that builds activates without a press, local and remote;
one that does not keeps the running version and shows why;
`pendingVersion`/Reload go.

## What

- Save a station file (editor, mirror, agent landing) → within ~2 s of the
  last change, if the new version builds and evaluates, it is running; the
  station's History gains `Reloaded on its own` with the file delta.
- If it does not build, the running version keeps serving and the frame
  reads `reload-failing: <why>` — including a view that fails to build.
- No `pendingVersion` on the wire, in Settings or the CLI; `host.reload`
  remains the retry a `reload-failing` station offers.
- An open desk keeps working through the swap: actions in flight finish on
  the old version, the view remounts on the new fingerprint without a 404.
- The same on remote machines: the owner activates whatever synced.

## How

- `station-hosting.ts`: `activateWhenQuiet(state)` runs the reload body
  (`:3705-3790`: `admitReload` `:2165-2174`, `contested(collectClaims())`
  `:3712`/`:1434-1438`, `publishWorld` with one `reloadTarget`,
  `persistActivatedPins` `:3716`, `recordReload` `:3783`) for a directory
  whose `ready.versionFingerprint !== activation.versionFingerprint` once the
  directory's whole fingerprint has been unchanged for 2 s (injected timers;
  the poll at `:546` already sees changes). Delete
  `reloadFailingRunningVersions` (`:2182-2210`) and its call (`:2586`) —
  subsumed. The History entry is authored by the station with subject
  `Reloaded on its own` and the file delta (`StationChangeFiles`,
  `packages/tend/src/handle.ts:552`, computed from the two fingerprinted
  trees). A contested id refuses with `duplicateStationMessage` and wears
  the existing collision frame.
- View failure: at `:2495-2516`, set `state.ready` with
  `view: { status: "failed", detail }` so the reload runs and the frame says
  `reload-failing: <the view's failure>`; `:1584-1585` narration folds into
  that.
- Hot swap: `commit()` (`:766-771`) uses the existing `startNext` then
  `drainPrevious` (`:779-791`) — install the next, then drain the previous;
  `pruneViewHistory` (`:1375-1382`) keeps the previous fingerprint until the
  drain completes. Verify `packages/renderer/src/stations/RegionView.tsx`
  remounts when `view.fingerprint` changes (add if not).
- Remove `pendingVersion`: `:1633-1637` and the other projection sites
  (`rg pendingVersion`), `packages/protocol/src/board-snapshot.ts` and the
  decoders (`board-stream.ts:191-203`, `daemon-channel-client.ts:186-209`),
  `SettingsPage.tsx:106, 633-645` (the `outdated` word and the Reload press
  go; Reload stays only on a `reload-failing` row), the CLI listing.
- Remote: `remote-stations.ts:1603` calls `host.activate` whenever
  `sync.activeFingerprint !== input.fingerprint`; `remote-hosting.ts:1099`
  stops consulting a pending record; the hosting daemon runs no quiet
  window of its own, and a version that machine refused waits for a newer
  version, a move or Reload.
- The Workers land flow (`installingReservedSource`, `:2861, :3600`) already
  activates at land — unchanged.

## Tests

- `station-hosting.test.ts`: after a file change the new version is active
  within the injected 2 s window and not before; a burst of saves inside
  the window activates once; a version whose `tend.station.ts` throws leaves
  the old one running and wears `reload-failing`; a version whose view
  fails to build does the same with the view's words (regression for
  `:2495-2516`); an action started on the old version completes with its
  result after the swap (no `retiredActivationError`); the previous view
  fingerprint is still served until the drain ends; the History entry has
  the station author, the subject and the file delta; a contested id is
  refused; a `reload-failing` station's `host.reload` still works.
- `remote-stations.test.ts`: an older active fingerprint on the host leads
  to `host.activate`, not pending; `remote-hosting.test.ts`: activation no
  longer needs a pending record.
- Protocol/renderer: `board-stream` and `daemon-channel-client` tests
  refuse a snapshot that still carries `pendingVersion` (exact keys);
  `SettingsPage.test.tsx`: no `outdated` row; Reload shows only on
  `reload-failing`; `RegionView.test.tsx`: remount on fingerprint change.
- `examples/stations/brian` suites stay green (they read the projection).

## Done when

- `bun run test stations core ui examples` green; `test:gate` green.
- On the daily driver (Brian's press): editing a station file lands within
  seconds without Reload; a broken edit shows `reload-failing` and the old
  version keeps answering; a Workers desk open during the swap keeps its
  view.

## Ref

Spec §2.7, §5 item 1.

## Comments

- 2026-10-09 (land): Done. Landed on main: a station directory whose whole fingerprint stands still for two seconds (injected timers) activates its built version through the reload body, and the station authors a `Reloaded on its own` History entry with the file delta; a burst of saves activates once; a contested id stays on its collision frame. A version whose `tend.station.ts` or view fails to build keeps the running version and wears `reload-failing: <why>`; REL-06's `reloadFailingRunningVersions` is folded in and gone. Hot swap installs the next activation, then drains the previous one, whose in-flight actions finish with a live handle and whose view fingerprint is served until the drain ends; `RegionView` remounts on a new fingerprint. `pendingVersion` is gone from the state document (a ladder rung drops it), the board snapshot, both decoders, the merger, Settings, sidebar, menus, palette and the CLI; Reload shows only on a `reload-failing` station and `host.reload` stays its retry. Remote: the owner calls `host.activate` whenever the host runs another fingerprint; a refused activation keeps the synced record, wears `reload-failing` and is not retried every pass until the fingerprint changes or Reload succeeds. Tests: `station-hosting`, `remote-stations`, `remote-hosting`, `board-stream`, `daemon-channel-client`, `SettingsPage`, `RegionView`, renderer shell suites, cli, acceptance, `examples/stations/brian`; `check-types`, `check-deps`. Left for Brian: the daily-driver lines of "Done when" (an edit landing within seconds without Reload, a broken edit showing `reload-failing` while the old version answers, a Workers desk keeping its view through the swap) wait for the next alpha install.
