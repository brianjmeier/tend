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

- [ ] Every pair of board colours differs in hue by at least 30° (or ΔE ≥ 20) in both themes and meets
  contrast on the sheet. Proof: `design-system.test.ts`.
- [ ] A selected accent box keeps its accent stroke and gains the selection halo. Proof: `BoardCanvas.test.tsx`.
- [ ] `docs/design-system.md` names the board tokens. Proof: the diff.
- [ ] Visual proof: fixtures 06 and 07 on desk in light and dark.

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
