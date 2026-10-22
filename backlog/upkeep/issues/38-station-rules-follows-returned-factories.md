# UPK-38 — check-station-rules sees what a factory returned from a factory reads

ID: UPK-38
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

R-86, from report 20: `bun run check-station-rules` exited 1 on tend main
with `examples/stations/brian/lib/lanes/lane.ts:81: cannot see what stampOf
reads`. That red gate hid any real regression.

The station code was sound. `memoryRules(stampOf)` returns
`isNotParked: (lane) => rule(…stampOf(s)…)`. The PRs view reaches it through
`refusalsOf(fixLane, …)`, which evaluates `fixLane.rules` and so
`isNotParked("fix")`. The engine resolved `isNotParked` to its arrow through
`memoryRules(headOf)`. Then `argumentsOf` bound only the `lane` argument at the
inner call and dropped the values bound when the callee was reached
(`stampOf` → `headOf`). So `stampOf` looked opaque.

## What

- `tooling/station-rules/definitions.ts`: `argumentsOf` starts from the values
  the callee was resolved with, then adds the caller's values and the call's
  arguments. Every caller gets the fix: rule discovery, rule evaluation
  (`memberOf`), `possibleValues`, and the closure walk.
- `tooling/station-rules/lint.test.ts`: four tests cover a factory returned
  from a factory, on both the discovery path and the evaluation path. A traced
  outer argument passes. An opaque (`declare const`) outer argument is still
  reported.
- No station code changed and nothing is exempted.

## Comments

- Landed in the commit `fix(station-rules): follow the arguments a returned factory closes over`.
  `bun run check-station-rules` passes. Station-rules, lanes, prs and backlog
  tests are green.
