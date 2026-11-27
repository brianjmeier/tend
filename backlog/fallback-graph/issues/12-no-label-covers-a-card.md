ID: FG-12
Status: ready-for-agent
Type: task
Created: 2026-11-27
Blocked by: FG-11
Spec: [Fallbacks are two kinds of map](../spec.md), section 9

# No line's words cover a card's words or another line's

**Why**: Nothing a person reads is covered or cut; it is a defect, not a known limit.

**What**: Rows get the room their labels need, and a label sits on the free side of its line, so a dense map needs no Tidy to be read.

**How it is proved**: a layout test on a ten-card map with its lines, as kept (no Tidy): every label inside the canvas, none over a card or another label; the same at 380 in the list form. Checked by eye at 1440 and 380, light and dark.

**Ref**: `apps/app/src/settings/fallbacks.tsx` (`spread`, `drawnLine`), `fallback-map.ts` (`freeSpot`, `tidy`, `canvasHeight`).

## Comments
