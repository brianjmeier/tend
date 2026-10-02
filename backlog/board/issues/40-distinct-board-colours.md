# BD-40 — Board colours stay distinct in dark mode, and selection has its own colour

ID: BD-40
Status: ready-for-agent
Type: bug
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding "board colours collide"
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

The guidance gives colours meanings (accent is the recommended option, amber is open or changed). In
dark mode the accent box and the amber box are both gold (`--color-accent` #d9b477 and `--color-amber`
#e0bb66, `packages/kit/src/design-system.css:314`, `:321`), so the recommendation cannot be told from the
open item. In light mode the accent stroke (#5b63c9, `:95`) is the selection's stroke too
(`BoardCanvas.tsx:1051` against `:200`), so an accent box looks selected.

Evidence: [shots/07-comparison-two-columns.desk-dark.png](../evidence/2026-09-23-audit/agent-drawings/shots/07-comparison-two-columns.desk-dark.png), [shots/06-comparison-options.desk-dark.png](../evidence/2026-09-23-audit/agent-drawings/shots/06-comparison-options.desk-dark.png),
[shots/06-comparison-options.desk.png](../evidence/2026-09-23-audit/agent-drawings/shots/06-comparison-options.desk.png).

## Outcome

The board has its own colour tokens, with dark values that differ in hue and not only lightness, and
the SVG image uses the light values. Selection is drawn with a token outside the palette (a halo and
handles) rather than by recolouring the stroke.

## Acceptance criteria

- [x] Every pair of board colours differs in hue by at least 30° (or ΔE ≥ 20) in both themes and meets
  contrast on the sheet. Proof: `design-system.test.ts`.
- [x] A selected accent box keeps its accent stroke and gains the selection halo. Proof: `BoardCanvas.test.tsx`.
- [x] `docs/design-system.md` names the board tokens. Proof: the diff.
- [x] Visual proof: fixtures 06 and 07 on desk in light and dark. Proof: `tooling/visual/board-scenarios/bd40-colours.ts`,
  [before](../evidence/BD-40/before/) and [after](../evidence/BD-40/after/).

## Scope and non-goals

No new colours; the same eight names.

## Existing tickets

[BD-19](19-hover-outline.md)'s hover ring and [BD-08](08-arrow-endpoint-handles.md)'s bind-target halo
use the selection token this ticket adds. This ticket is therefore P1 and ordered just before BD-19.

## Defaults taken

The implementer picks the dark hues within the test's bounds; tokens are one place to change.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. Moved from P2 to P1 and ordered before BD-19, because the hover ring and the bind-target halo need its selection token.

2026-10-01 — Built on `claude/bd40-distinct-board-colours`. The board has its own tokens (`--color-board-*` and `--color-board-selection`, the same values in `packages/boards/src/board-palette.ts`, which the agent's image draws in light); the app accent is untouched. Dark board accent moves to indigo #a3a9f2 and dark board muted to #909099; every pair, the selection included, is at least ΔE 20 (CIE76) apart in both appearances and 3:1 on the paper. A selected shape keeps its colour and gains the selection's halo; handles, marquee, group box, snap guides and the bind-target halo wear the selection's colour. The agent's dashed presence ring stays amber.

2026-10-01 — Brian's rulings on the PR: the agent's dashed presence ring gets its own token, `--color-board-presence` (#b0388e light, #e57fc8 dark), held to the same distance and contrast tests; the agent image keeps recolouring the stroke for a selection; the indigo dark board accent stands. Then: the agent's presence label (kit `Presence`) wears the same presence colour as its ring, text and dot, so ring and label read as one.
