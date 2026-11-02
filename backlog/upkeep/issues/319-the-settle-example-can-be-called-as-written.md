# UPK-319 — The settleEffect example in the cut-off-write refusal includes reason, so it can be called as written

ID: UPK-319
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-438 (report 256). UPK-318's refusal told agents "Settle it with actions.prs.settleEffect({ pr: 3902, lane: 'fix', outcome: 'never-ran' }) or the Settle press on its row", but the action requires `reason`, so copying the example was refused. sage-yak had to work that out on #3902. Each station wrote its own example text (`settleCall` in the lanes store spec, two hand-written refusals in the PRs store, and the action descriptions), so they drifted.

## What

- `examples/stations/brian/lib/lanes/store.ts` owns the example: `settleEffectCall(target, key, lane, reason)` and `settleWordsOf(target, key, lane)`. A station's `settleCall` is now a `{ station, keyField }` target, not a string builder; refusals ask for `reason: '<what you checked>'`.
- The PRs store's two hand-written refusals and the PRs and Backlog `settleEffect` descriptions are built from the same function.
- `examples/stations/brian/testing/settle-call.ts` reads every `settleEffect` call out of a text; the lanes-store test validates the refusal's call against a settleEffect input schema, and the PRs and Backlog station tests validate their description's call against the action's own input with `validateActionInput` (every required field present, no unknown field).

## Comments

- Landed in the commit that adds this ticket (trailer `R-438 · UPK-319`).
