# ST-27 — Settings says when the station list cannot be read

ID: ST-27
Status: done
Type: task
Created: 2026-09-25
Blocked by: none
Spec: [Stations](../spec.md)

## Problem

The shipped Workers station declares switch settings. A renderer that does
not decode those fields loses the entire `stations.list` answer. Settings then
shows an empty Shipped section and may call Workers "Yours" because it cannot
classify the snapshot contexts without the station list. A malformed setting
can instead reach the Configure sheet and fail while drawing it.

## Outcome

The renderer decodes the SDK's admitted settings schema, shows the daemon's
list refusal with Retry when the read fails, and claims no Shipped or Yours
classification until a successful read restores the list.

## Acceptance criteria

- [x] The shipped Workers schema with its two switches decodes, and an
  unknown or malformed field refuses before Settings renders it.
- [x] A failed `stations.list` read is visible in Settings › Stations with
  Retry; it does not display "Shipped 0" or classify snapshot contexts as
  "Yours" without station metadata.
- [x] A successful later read clears the refusal and restores the list.
- [x] Focused renderer tests, types, dependency boundaries, and desktop and
  mobile builds pass on the current-main child branch.

## Comments

2026-09-25 — Split from historical provider PR #304 during its current-main
replay. That PR called this renderer bug ST-21, but canonical ST-21 belongs
to ST-16's inference credential and ST-22–26 are reserved on the backlog
branch. Those tickets remain untouched. The
implementation is on the child branch after ST-11/ST-19; the reviewed fix and
its exact-head local checks are complete. Historical visual captures are under
[the station-list evidence](../evidence/2026-09-23-st27-stations-list/README.md).

### Historical ST-21 switch-list bug, closed by ST-27 carried during backlog reconciliation (2026-09-27)

The earlier ticket is retained below as history; its old status and wording do not replace this ticket.

> # ST-21 — Settings › Stations lists a station that declares a switch
>
> ID: ST-21
> Status: ready-for-agent
> Type: bug
> Priority: launch-critical (a stranger's first run)
> Created: 2026-09-23
> Blocked by: none
> Spec: [Stations](../spec.md)
> Project: Stations
> Was: headless run of main 615df5b3, 2026-09-23 (runbook §8.1)
> Difficulty: XS
> Model: Fable 5.1
> Effort: low
>
> ## Problem
>
> **Launch-critical.** On a fresh install Workers is the one shipped station, and
> it declares two `switch` settings. The renderer cannot decode them, so
> Settings › Stations cannot list any station. It shows **Shipped 0**, puts
> Workers under **Yours**, and hides Configure, Customize and Fix with an agent.
> A stranger's first run therefore has no door to the settings that make Workers
> run (see LD-09).
>
> - The SDK has a fifth setting kind: `packages/tend/src/settings.ts:19`
>   (`{ kind: "switch"; title: string; default?: boolean }`, added in a1b5912c).
>   The kit already renders it (`packages/kit/src/station-settings.tsx:88`).
> - The shipped Workers declares two switches:
>   `examples/contexts/brian/contexts/workers/settings.ts:9-10` (`gcloudAuth`,
>   `tunnels`). It is bundled as the native station by
>   `tooling/build/context-source-bundle.ts:72-76`.
> - The renderer's decoder knows only four kinds:
>   `packages/renderer/src/client/shared-verbs.ts:268`
>   (`settingKinds = ["text", "list", "machine", "secret"]`). `:274` throws
>   "The daemon answered stations.list with an unknown shape." for the first
>   switch, so `listStations` (`:367`) rejects.
> - The shell swallows the rejection. `packages/renderer/src/shell/Shell.tsx:565-569`
>   passes `() => {}` as the error handler, so `stations` stays `[]` and Settings
>   draws from the board alone.
> - Desktop, phone and the live harness share `wireVerbs`, so every surface is
>   affected.
>
> Evidence: [Settings on main, Shipped 0, Workers under Yours](../evidence/2026-09-23-headless-run/settings-shipped-0-native-under-yours.png).
>
> ## Outcome
>
> Settings › Stations lists the shipped Workers under Shipped with its switches,
> and Configure and Customize can be reached. The renderer's decoder cannot drift
> from the SDK's list of setting kinds again. A `stations.list` that fails to
> decode is shown in Settings, not dropped.
>
> ## Acceptance criteria
>
> - [ ] `wireVerbs(...).listStations()` decodes a station whose schema holds a
>   `switch` field (with and without `default`). Proof: a test in
>   `packages/renderer/src/client/` that feeds the Workers schema from
>   `examples/contexts/brian/contexts/workers/settings.ts` through a fake `call`.
> - [ ] The decoder takes its list of kinds from the SDK's own declaration, or a
>   test fails when `packages/tend/src/settings.ts` gains a kind the decoder does
>   not know. Proof: that test.
> - [ ] A rejected `listStations` shows a sentence in Settings › Stations instead
>   of an empty Shipped section. Proof: a `Shell`/Settings render test with a
>   client whose `listStations` rejects.
> - [ ] Visual proof: a screenshot of Settings › Stations on a fresh world, with
>   Workers under **Shipped 1**, its two switches drawn, and Configure reachable.
>   Taken with the live harness (runbook §3) and attached under
>   `../evidence/`.
