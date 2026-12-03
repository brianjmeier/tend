# WB-07 — The board helpers re-derive what the boards package already knows

ID: WB-07
Status: done
Created: 2026-09-15
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Project: [Stations](../../stations/spec.md)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: XS
Model: Opus 5.5
Effort: low

## Problem

The pure helpers under `examples/board-authoring/` (copied into
`examples/contexts/brian/lib/board-authoring/`) may only import types from
public `tend`, so four things the `packages/boards` package already defines are
re-derived by hand. The simplify pass on #210 found them and left them, because
each fix widens the public `tend` surface for an examples-only helper. None is a
correctness bug today; this ticket records them so the decision is made once.

WB-06's `flowchart-revision.ts` inherits item 2 (its own literal `500`) and
item 1 by way of `layoutBoxes`; the outcome here settles it for both files.

## The four re-derivations

1. **Box width.** `mermaid-flowchart.ts` sizes every box for its whole label on
   one line at `text.length * 9 + 40`. The daemon's `fitBoxToText`
   (`packages/boards/src/board-text.ts`) widens only to the longest single word
   at `BOARD_LABEL_CHAR_PX` (7) per column plus inset, wraps the rest, and
   grows height per line. Because 9 exceeds 7 the daemon's re-fit is a no-op on
   helper output: boxes come out wider than needed, never narrower, so they do
   not grow into a neighbour after the write. Conservative, not a collision
   risk; still a divergence in what "fits" means.
2. **The shape limit.** The helper refuses at a literal `500`; the daemon's
   `BOARD_MAX_SHAPES` (`packages/boards/src/board-geometry.ts`) is the same
   number, duplicated. The daemon validates the real limit at apply time, so the
   helper's check is only an early refusal.
3. **Extent.** `extentOf` computes bounds over the boxes and self-loop bends the
   helper generated. `boardShapeBounds` (`packages/boards/src/board-layout.ts`)
   does the same for every shape kind, including text and file cards.
4. **Block stacking.** Several diagrams in one source are stacked by the
   previous block's extent. `relativePlacement` anchors on a shape ID, not an
   extent, so reuse would mean synthetic anchors — more code, not less.

## Outcome

Either the helpers reuse the package's definitions through a public `tend`
re-export (`fitBoxToText`, `BOARD_MAX_SHAPES`, `boardShapeBounds`), or the
divergences are accepted and written down beside the helper. Item 4 is likely
accepted as-is; item 1 is the only one that changes drawn output.

## Open questions / prerequisites

Whether `tend` should export board text metrics at all: an authored context
that measures text is a context that can disagree with the renderer when the
renderer changes. If it does, the surface table
(`packages/protocol/src/context-view-surface.ts`) may need the promise too.
Whether the acceptance test that copies the helper into the profile should
assert the two copies use the same metric as the daemon, or only each other.

## Comments

Found during the #210 review and simplify passes on 2026-09-15; recorded here
at Brian's request rather than in session memory.

2026-09-18 — Adopted into the [Stations](../../stations/spec.md) project.
The call answered the open question (28:55): the helper is not examples-only,
it is Tend's. Closes into [ST-08](../../stations/issues/08-board-authoring-is-tends.md)
when that ticket is accepted; once the actions live in core the four
re-derivations are gone by construction.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **needs-triage**.
Ranked **#23 (P1)** in the 2026-09-22 prioritization.
Assignment: XS · Haiku 4.5 · low effort — The ticket itself says it closes automatically into ST-08 (Stations project, status ready-for-agent, not yet done) once that ticket is accepted -- confirmed still open via backlog/stations/issues/08-board-authoring-is-tends.md's Status: line. Nothing to do here but wait; when ST-08 lands this closes mechanically.

Still waits on: ST-08.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — [BD-25](../../board/issues/25-boxes-sized-to-labels.md) (Board project) sizes each flowchart box with `fitBoxToText`, which removes item 1 once ST-08 has moved the helpers.

2026-09-24 — ST-08 and SDK-09 landed through PR #377. The helpers now live in
`tend/kit` and import `fitBoxToText`, board limits, `boardShapeBounds` and
`isBoxKind` from `packages/boards` directly; the duplicated example copies
are gone. This closes the four re-derivations without widening the authored
SDK surface.
