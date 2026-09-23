# ST-11 — defineContext reads in one screen

ID: ST-11
Status: ready-for-agent
Type: task
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: SDK-08

## Problem

The code was meant to be the pitch. On the call search could not find
`defineContext` (13:21); it sits at line 1801 of the 1,988-line
`packages/tend/src/index.ts`, with some twenty `if`s in the 120 lines around
it. Brian read it as "the code is already too messy to read. Now I'm noticing
oh so many ifs" (13:43). Tiago's later point is the same one: the SDK is
small, so its shape should be legible at a glance (22:22).

## Outcome

The context shape (id, title, icon, every, arrival, actions, view) lives in
its own file under ~150 lines with validation elsewhere; a reader finds every
DSL key there; `index.ts` re-exports and nothing else changes.

## Acceptance criteria

- [ ] `packages/tend/src/context-config.ts` (the chosen name) holds the
  `StationConfig` type and `defineStation` (the primary name since the station
  rename; `defineContext` is its deprecated alias) with every key documented in
  one comment each; no key is documented anywhere else.
- [ ] Validation and normalisation move to a sibling module; `defineStation`
  calls it once.
- [ ] `index.ts` re-exports; no caller changes; `check-types:core`,
  `check-deps` and the SDK tests pass unchanged.
- [ ] Frame 4:00 of the demo (ST-01) is a screenshot of that file.

## Comments

2026-09-18 — Filed from the canvas (SDK-08) into the Stations project. XS.
