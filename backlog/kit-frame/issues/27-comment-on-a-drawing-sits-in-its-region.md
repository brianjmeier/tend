ID: FRAME-27
Status: in-review
Type: task
Created: 2026-11-28
Spec: [The app drawn from the kit](../spec.md)

# Comment sits in a strip above the board, far from what it comments on

**Why**: Brian, 28 Nov: "The positioning of 'Comment' is weird." The Comment press shares a monospace strip with the provenance line, right-aligned above a sheet whose drawing is at the far left. Nothing shows what a comment attaches to.

**What**: Commenting starts from the thing being commented on. Options in [the prototype](../garden-layout/prototype.html), section FRAME-27:
- A: each region's head carries its own Comment glyph, shown on hover and focus (always shown on touch).
- B: selecting a region or a spot on it shows a small bar there with Comment (and Keep for a proposed region). A spot gets a numbered pin with its bubble on the drawing.
- C: clicking a region drops a reference chip into the composer ("Sketch ×"); the turn carries the reference, and there is no Comment press.
- D: the old board (`origin/backup/main-before-gardens`, `packages/renderer/src/boards/BoardComments.tsx`, `comment-outbox.ts`, `board-comment-layout.ts`): numbered pins on the canvas, a Comments panel with "show resolved", and one Send that hands the batch to the Tendy. The old composer also carried the board's selection ("Lead console · 1 selected"), which is C.

**Ruled (28 Nov)**: option B, "Point, then comment" (FD-R92). Selecting a region or a spot on it shows a small bar there with Comment (and Keep for a proposed region); a spot comment leaves a numbered pin with its bubble on the drawing, and the message to the Tendy names the region and the spot. The old pins (`board-comment-layout.ts`) are the part to salvage.

**How it is proved**: No Comment press stands outside a region. Commenting on the house's door sends the Tendy a turn naming the region and the spot, and the person sees that sentence before it is sent.

**Ref**: `apps/app/src/comments/`, `parts/comment/`, `parts/region/`, `.scratch/html-board-comments/`, the old board files named above.

## Comments
2026-11-28: Brian locked in option B ("F27 B"). Status set to ready-for-agent.
2026-11-28: Brian answered what the ruling left open (FD-R103, FD-R106, FD-R107, question 53): Comment on "Any region, we already had this on old comments. Can't we reuse?" (read the old comments code on `origin/backup/main-before-gardens` first and answer that in the plan); a spot is chosen by pointer only; a selected region's bar holds Comment, Keep and Drop, and "Keep locks it at once"; comments still go as one batch with one Send; the unused `mark` field is deleted in the same change as the spot.
2026-11-28, evening (FD-R128): "Every card on the canvas" takes a comment: regions, drawn pages, lists, asks and proposals.
2026-11-28: The wire and the daemon are built on brian/night-framespot. A comment can be on a spot (across and down in percent, refused on markdown). commentSentence in packages/protocol makes the sentence. The letter and board.threads say where each comment is. The canvas, pin, bubble and the draft's line are still to build in the app, so the status stays.
2026-11-28: The wire and the daemon now take a comment on any card: a drawn page (whole, a block, a spot), a region of the board, or a part the page draws by its title; threads kept before read as page comments. boards.keep makes one proposed region real at once beside Lock layout. The app half (the bar, Keep and Comment on every card, the pin) is still to build, so the status stays.
2026-11-28: Review fixes on the wire, on brian/night-framespot: one ask is its own kind ({ kind: "ask", ask }), checked by the daemon as one the receiving Tendy asked and worded from its question whole; the region kind names no card and reads the board's title at the send; a waiting proposal takes a region comment; a card name holding a line break is refused; Keep on a proposal that needs earlier ones says to keep those first or press "Lock layout", and one that changes nothing is simply applied. Status stays ready-for-agent: the app half is not built.
2026-11-29: On brian/night-commentwire, from brian/canvas-line: the spot's wire and S8 (a comment is about a page, a region, a part or an ask; kept threads read as page comments) came over in one squashed merge of brian/night-framespot. S9 adds the app's keep act: it calls boards.keep with its board and proposal and is offered beside Drop, Discard and Lock layout, with no press drawn until the bar. Status stays ready-for-agent: the bar and the pin are not built.
2026-11-29: On brian/night-point, from brian/canvas-line: S10 is built. A press or keyboard focus selects a card, and Esc or a press on the ground clears it. Its bar holds Comment on every card, plus Keep and Drop for a proposed change. A comment on a whole card, or on a markdown block in it, reads back as the sentence its Tendy reads and goes with one Send. The page's Comment mode, "The page as a whole" and the open-thread count are gone. S11 (a spot with its pin) is not built, so it is still to do in this ticket.
2026-11-29: On brian/night-pin, from brian/night-point: S11 is built. After Comment by pointer on a words or scripted card, a clear layer takes one press on the drawing and places a numbered pin at that spot, in percent, with the comment's box beside it inside the canvas's open part, never under the bubble. Esc or a press off the drawing comments on the page as a whole; Comment by keyboard never asks for a spot. Pins count drafts and open threads down the card, step apart, and keep their place as the canvas pans and zooms. A thread older than its region's drawing says "The drawing changed after this comment." spreadPins and placeBeside are copied from the old board's comment layout.
2026-11-29: S11's review fixes on brian/night-pin: a press off the drawing while a spot is asked for goes through and only ends the asking; Enter or Space on the bar's Comment asks for no spot; pins step apart by their drawn size and the box stands beside the pin as drawn at any zoom and on touch; a pin's box closes with its card's selection; Esc is named only where there are keys; a press that places a spot opens no link; a changed card's outline is drawn again. Left: "The drawing changed after this comment." is still said for an unchanged page newly shown in a second region or moved to another, since the data has no time for a page's revision; a time for the page's current revision on pages[] would settle it.
