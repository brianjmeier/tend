ID: FRAME-24
Status: in-review
Type: task
Created: 2026-11-28
Spec: [The app drawn from the kit](../spec.md)

# What a Tendy draws does not feel in place

**Why**: Brian, 28 Nov: "If the agent draws something, it should feel in place." The house lands in the top left of a white sheet several times its size, in colours chosen for paper. Its provenance line is in a code font and says "at a time Tend did not keep."

**What**: A drawn region looks like part of the garden. Options in [the prototype](../garden-layout/prototype.html), section FRAME-24:
- A: a region is as big as its drawing, on the page's sheet colour with the kit's hairline and corner. The head shows the region's name and who drew it, in the UI voice. With no time kept, the head says nothing about time (`packages/view/src/fill.ts:265` today writes "at a time Tend did not keep").
- B: A, plus the theme's colours offered to the Tendy as named swatches in the drawing tool's description, so a drawing can match light and dark. Tend never recolours what it was given.
- C: A, plus arrival: a new or changed region shows the accent outline for a few seconds and is scrolled into view, and its turn carries its card (FRAME-23 C).
- D: the old canvas places a drawing at its own size on an endless board, and fit zooms to what is drawn.

**Ruled (28 Nov)**: option C, "It arrives where you are looking" (FD-R92). A region is as big as its drawing, in the kit's card look, with no time words when none was kept; a new or changed region shows the accent outline for a few seconds and is scrolled into view, and its turn carries a card of what it drew.

**How it is proved**: The house from the shot is drawn at its own size inside a region with the kit's card look. The region's head reads "Sketch · Devbox check drew this" in the UI font, and no words say the time was not kept.

**Ref**: `packages/view/src/fill.ts` (provenance words), `apps/app/src/descriptions/parts/region/`, `parts/sketch/`, FRAME-21.

## Comments
2026-11-28: Brian locked in option C ("F24 C"). Status set to ready-for-agent.
2026-11-28: Brian answered what the ruling left open (FD-R102, FD-R105, question 53): a words-only page gets its size from "Tend's script measures it" (Tend's own script in the sealed frame, never the Tendy's); a region changed while he was away stays outlined until it has really been in view ("If the element is not in view because of scroll zoom, or whatever it does not count as seen"), what he has seen being kept per garden; the turn's card is words and a glyph; no word "new", the outline says it; a region with no title takes its page's own name. Tying the unseen to the Tend press is FRAME-31.
2026-11-28, evening (FD-R123 to FD-R127): a words page is measured from outside and runs no script at all ("Measure from outside, no script inside"), proved on the WebKit bed first; its links "Open once the card is selected"; seen is kept in the daemon's general store (AFTER-41); in view is "Half the card, 50% zoom, one second"; the first opening counts everything as seen; and on arrival: "Never move the canvas. An arrow appears on the closes edge pointing to where the unseen elements are, like a compass, so the user is encoranged to pan there. Clicking the arrow moves the canvas to it."
2026-11-28, night: slices S4 and S5 built on brian/night-sealproof. A drawing is a card of the kit's look as wide as its drawing up to 720 px, headed "Sketch · Devbox check drew this" in the UI font, the age only when Tend kept the time; the head corner is gone. A words page's frame is sandboxed to exactly allow-same-origin, runs no script, and is sized from outside by the window's own observer; a scripted page's frame takes the size Tend's script in it reports; both within 720 by 4,000 and never shrinking while one page shows. The seal bed draws the app's own frame (line 11). Outlined-until-seen and the compass arrow are S6 and S7.
2026-11-29: slices S6 and S7 built on brian/night-seen. A drawing whose mark (its time drawn, and for a page its revision) differs from the one kept as seen carries the accent outline, 2 px out, until it has been half in the open part (the pane less the open bubble), at 50 % zoom or more, in a shown window, for one second; the marks are kept per garden in the daemon's store under tend.canvas.seen.<tendy>, followed live, and an archive from this window writes nothing for it. The canvas never moves by itself: one arrow per edge of the open part points at the changed drawings beyond it, with their count when more than one, and its press brings the nearest into view. A turn that drew with board.page, board.scripted or board.draw shows Drew on the board and the card's name in the bubble; hover and focus outline the card, a press moves the canvas to it and focuses it; where no canvas is beside the bubble it is words.
2026-11-29, review fixes (FD-R155): drawings that come into view in the same second are kept as seen in one write, a window that opens hidden marks nothing until shown, a wide short card is seen at 100 %, the outline is the card's own, a turn's card that goes away puts its light out; the arrows stand clear of the zoom corner and the Tendy and do not show while the bubble covers the canvas (one covers rule, shared with the asks); an arrow or a turn's card moves the canvas only as far as brings the card into the open part, and not at all when it is there.
2026-11-29: Third look's fixes on brian/canvas-line (LOOKFIX3). A selected card's outline is 3 px of ink, 4 px out and rounded with its corners, where a changed card's stays 2 px of accent, 2 px out. A kept proposal that adds a card reads as that card, its name in its head over "Nothing is drawn on it yet.", and focus stays on the card after Keep. Tab brings a card in with the same margin as an arrow. Report: `canvas-line-LOOKFIX3-REPORT.md`.
