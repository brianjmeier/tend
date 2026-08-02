# 15 — Simplify the app: hand voice retreats to the agent

Type: task
Status: resolved

## Question

Brian, 2026-08-01, with a screenshot of the live 0.1.3 app: "We have gone too
far with the sketch style look and is hard to read in some cases… simplify the
design, improving the readability and usability." Buttons, stamps, statuses
and helper text all speak in hand at once, so nothing reads as chrome and
nothing looks clickable.

## Decisions (Brian, 2026-08-01, question round)

1. **Handwriting survives as the agent's voice + the wordmark**: the agent's
   live status line on a session row (`.session-card__agent-status`) and
   `.brand__name`. Board content keeps its hand when the board is on — it is
   the drawn surface, and experimental.
2. **Context-authored presentation prints firm with tone color**: the status
   words (Watching, Ready) and helper lines. Tone colors stay for
   glanceability.
3. (Landing half is ticket 16.)

## Spec

- `.context-region__margin-note`: hand → firm sans, small, tone variants kept.
- `.session-card__state--*` stamps: drop `rotate` and the worn-edge
  `mask-image`; straight bordered chips. `--unreachable` leaves the hand and
  joins the family's print (critical color).
- `.artifact-action`: a real button — firm border, radius, sans label; the
  freehand `ActionFrame` SVG (ArtifactPanel.tsx) is removed outright.
- `.artifact-checkbox`: freehand box/tick paths replaced by one clean rounded
  square + one clean tick.
- `.artifact-field > span`, `.artifact-checkbox__label`: firm sans.
- `.artifact-canvas__glance` / `__label` (the presentation strips): print
  firm; the `--mono` variant stays mono.
- Untouched: `.session-card__agent-status`, `.brand__name`, the interactive
  board surface and its drawn marks.
- Gates: `bun test` 0 fail, `bun run check-types`; no Rust.

## Answer

**Resolved 2026-08-02**, implemented by Fable inline (Brian: "Fable 5 is best
here, so no Opus"). Gates: 900 bun / 0 fail, `check-types` clean on all three
projects. No Rust. QC: `docs/ui-audit-20260802-app-simplify/`, both themes.

The hand voice now has exactly three homes: the agent's live session line,
the wordmark, and the board's drawn marks when the board is on. Everything
else prints:

- Margin notes print firm small sans, tone colors kept, rotation gone.
- All four stamp variants are one straight chip recipe — `--unreachable`
  left the hand and joined the family; the worn-edge `mask-image` and the
  per-variant rotations are gone.
- `.artifact-action` is a real button (firm accent border, hover wash, sans
  label); the freehand `ActionFrame` SVG and its three wobble paths are
  deleted from `ArtifactPanel.tsx`.
- The drawn checkbox became a clean rounded square + straight tick; the
  four freehand box paths and two tick paths are deleted.
- Field labels and checkbox labels print firm sans 13px.
- **The voice rule inverted at its root:** `canvasMarkVoice` now sketches
  only elements stamped `author: "agent"` — user marks AND unstamped
  elements (context-authored presentation) print. The shipped agent path
  (pi-extension board merge) stamps every agent element, so agent boards
  keep their charcoal; context helper lines and glance strips print firm.
  Glance strips got an `--hand` modifier applied per element by that rule.

One test updated (the voice-rule pin, inverted with the doctrine comment
rewritten); no other test moved.
