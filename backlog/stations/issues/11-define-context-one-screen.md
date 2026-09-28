# ST-11 — defineContext reads in one screen

ID: ST-11
Status: done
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

- [x] `packages/tend/src/context-config.ts` (the chosen name) holds the
  `StationConfig` type and `defineStation` (the primary name since the station
  rename; `defineContext` is its deprecated alias) with every key documented in
  one comment each; no key is documented anywhere else.
- [x] Validation and normalisation move to a sibling module; `defineStation`
  calls it once.
- [x] `index.ts` re-exports; no caller changes; `check-types:core`,
  `check-deps` and the SDK tests pass unchanged.
- [x] Frame 4:00 of the demo (ST-01) is a screenshot of that file.

## Comments

2026-09-18 — Filed from the canvas (SDK-08) into the Stations project. XS.

2026-09-25 — [#296](https://github.com/brianjmeier/tend/pull/296) was
replayed on current main for review. `context-config.ts` is 123 lines;
`station-admission.ts` holds validation; `index.ts` re-exports the API.
The SDK types and dependency checks passed, and the 4:00 frame is in
[station evidence](../evidence/2026-09-23-close-gaps-stations/README.md).
ST-01's broader demo and pitch decision remains its own human ticket.

### Historical planning-branch notes carried from 242d0cac4

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done** (launch-critical).
Assignment: XS · Haiku 4.5 · low effort — Closing pass only: confirm packages/tend/src/context-config.ts, index.ts re-export and passing SDK tests, then flip Status to done and fix the defineContext->defineStation wording.

Out of date:

- Ticket names `defineContext`; the shipped implementation's primary export is `defineStation`, with `defineContext` kept only as a deprecated alias (packages/tend/src/context-config.ts:316,382).

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-stations`** (not merged yet). This ticket closes when that branch merges.
  - #2: `context-config.ts` is 124 lines, down from 386.
  - #3 and #6: the checks moved to `station-admission.ts`. `defineStation` calls `admitStation`
    once and then freezes.
  - #4: every key has its own comment.
  - #1: the view is documented as a file, where a reader looks for it.
  - #5: the `index.ts` header and the two `access` comments are reconciled.
  - #7 and #8: re-exports are in place, and the gates are green.
  - #9: the whole file is framed in Tend's own editor,
    `backlog/stations/evidence/st-11/station-code-whole-file-1440x2520.png`.
  - #10: the refusals say `defineStation`, and "A station id/title is required".
  - AC1 and AC2 text is edited on the branch.
- **Moved:** the other author-facing "context" sentences on the load path
  (`context-build.ts:212`, and the "could not be built" and "top level failed" headings) →
  [ST-25](25-load-path-speaks-station.md).
- **Needs Brian:** how the demo's 4:00 frame is shown ([ST-01](01-pitch-and-demo.md)). The 124-line
  file needs about 2,400px of height, so no real screen fits it unscaled. The options are the
  scaled whole-file image, a 1440×900 crop of `StationConfig` (lines 16–54, every key), or
  scrolling. This is ST-01's call and does not block ST-11.
- **Still to do at merge:** rename the title to "defineStation reads in one screen", tick the ACs,
  set Status to done, and update the README row. They are not done now because the code is not on
  main.
