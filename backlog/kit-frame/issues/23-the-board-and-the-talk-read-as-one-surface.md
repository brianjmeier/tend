ID: FRAME-23
Status: in-review
Type: task
Created: 2026-11-28
Spec: [The app drawn from the kit](../spec.md)

# The board and the conversation read as two apps side by side

**Why**: Brian, 28 Nov, on the 0.1.14 shot of the "Devbox check" garden: "the board and the layout are too separated. They need to integrate more." The board is a white sheet on a dark pane, the conversation is a column with its own rule, and the head sits above both. Nothing ties a drawing to the turn that made it.

**What**: The board and the conversation are one surface, and each points at the other. Options in [the prototype](../garden-layout/prototype.html), section FRAME-23:
- A: the board takes the page's colours and loses its sheet and frame; the conversation sits on the same surface with no rule between them.
- B: the board is full bleed and the conversation floats over its right edge.
- C: A, plus links between the two. A turn that drew something carries a card of the drawing; hovering the card lights the region, and the region's head names the turn.
- D: the old desk (`origin/backup/main-before-gardens`, `packages/renderer/src/boards/DeskStage.tsx`, `use-board-zoom.ts`): a full-bleed dotted canvas with board tabs and fit/zoom in its corners, a tool island, and the conversation as a column on the same surface.

**Ruled (28 Nov)**: option B, "Board full bleed, talk floats" (FD-R92). The board is the whole page (a dotted canvas, no sheet); the conversation is a panel floating over its right edge, collapsible to the foot. The canvas pieces of the old desk (zoom, fit, board tabs, tool island) are the parts to salvage for the stage.

**How it is proved**: A garden's body is one canvas with no sheet or frame; the conversation floats over its right edge, collapses into the foot and opens again, and the canvas behind it still pans and zooms. This replaces FRAME-17's two columns (FD-R44) on wide panes; the links between a turn and its drawing come with FRAME-24.

**Ref**: `apps/app/src/board/`, `apps/app/src/descriptions/parts/region/`, FRAME-17 (board two thirds, talk one third, FD-R44), the old board files named above.

## Comments
2026-11-28: Brian locked in option B ("F23 B"). Status set to ready-for-agent.
2026-11-28: Brian answered what the ruling left open (FD-R95, FD-R104, question 53): Home stays a column; of the old desk only Zoom and Fit come over; a phone gets the canvas with the talk opening from the foot; where he was on a garden's canvas is "Kept across reloads"; the folded conversation is "Per garden and kept"; asks sit on the canvas, first. The foot itself is reopened in FRAME-28: until he picks there, the conversation folds into today's foot.
2026-11-28, evening (FD-R125): the fold is kept in the daemon through a general store (AFTER-41), so it follows him across devices. The camera stays per device: "you save relative coordinates between 0-1 that then get scaled to the window size. Absolute coordinates don't even work if I resize the window on teh mac or move it across monitors. All those cases should be considered.."
2026-11-28, night (FD-R135): the conversation that "floats over the right edge and folds into the foot" is now the Tendy's bubble of FRAME-28: the Tendy stands in the canvas's bottom-right corner, its bubble is the conversation with the one composer, and it takes sizes he drags or steps through. The foot goes. Build the two together.
2026-11-28, night: S1 and S2 built on brian/night-canvas: a garden's body is one dotted canvas that pans and zooms (drag, wheel, ctrl-wheel, pinch, and a corner with zoom out, back to 100 %, zoom in and Fit), the talk floats over its right side from 720 px, and each device keeps the camera per garden as shares of the content. Status stays ready-for-agent: the Tendy's bubble (FRAME-28) is next on this branch.
2026-11-28, night: the floating conversation is replaced by FRAME-28's bubble, on brian/night-canvas. The canvas is handed the corner through `over`, and opening, folding and resizing the bubble never move it, with a test for each. A wheel over the transcript scrolls the transcript. Status set to in-review.
2026-11-29: Third look's fixes on brian/canvas-line (LOOKFIX3). The kept view is read against the column's 720 px measure, and the canvas keeps content still only when a card arrives or goes, so a reopen or a reload shows the zoom it was left at. The Send line is one more thing the open part is clear of. An empty board and an empty canvas both say "Nothing is drawn on this board yet." Report: `canvas-line-LOOKFIX3-REPORT.md`.
2026-11-29: Fourth look's fixes on brian/canvas-line (LOOKFIX4). A garden is the garden's canvas whatever its Tendy's role: the pull-request toolkit no longer carries its own template, so a Fixer gets the garden's, with its pull requests standing on the canvas as a card. A list or region the garden lacks yet draws nothing; the sentence naming a missing region is gone. Report: `canvas-line-LOOKFIX4-REPORT.md`.
