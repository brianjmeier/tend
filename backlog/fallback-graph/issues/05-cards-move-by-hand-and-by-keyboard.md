ID: FG-05
Status: done
Status was: done (built on brian/fallback-graph; its one-map shape is replaced by FG-08 to FG-12)
Type: task
Created: 2026-11-27
Blocked by: FG-04
Spec: [Fallbacks as a map you connect by hand](../spec.md), section 4

# Cards are placed by dragging or from the keyboard, and Tidy lays a map out

**Why**: "a graph you move": the owner places his configurations where they read best, and a map of ten cards stays readable.

**What**: A card drags (the board's carry, `CARRY_SLOP`), snaps to 8 and saves its place on release; Move… on its menu moves it with the arrow keys (8, or 40 with shift) until Enter, Escape putting it back, the new place said aloud. The canvas grows to the lowest card plus a row. Tidy lays the map out from the start down, three across, lines going back up bending to the side. Places compress across below 560 wide.

**How it is proved**: tests beside the canvas: a drag of 3 px is a press, not a move; a drag saves the snapped place; Move… with the arrows saves the same place a drag would; Escape restores it; Tidy on a ten-card map gives each card its own row and column, and is the layout `mapOfLadder` uses. A demo video.

**Ref**: `apps/app/src/board/board.tsx` (`lift`), the canvas of FG-04.

## Comments
