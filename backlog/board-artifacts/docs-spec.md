# Docs on boards, drawn on

Created: 2026-10-10 · Rulings: 2026-10-10
State: ready; [BA-12](issues/12-docs-drawn-on.md)

A page reads like a Claude Doc: one column of headings, prose, tables and
callouts, with diagrams set in the flow. The diagrams are board shapes, drawn
with the same tools, colours and routed arrows as the board, and editable by
hand. Anything drawn over a doc, by the person or the agent, holds on to the
element under it, so it follows the element when the agent revises the doc.

The case: the "Access primitive · pages" board (2026-10-10). The same worker
wrote five pages and, asked again, a Claude Doc. The doc read better. It had a
column, a type scale and hand-drawn diagrams with one accent box, checked by
screenshot. The pages had no margins, Mermaid flows shrunk to about 6 px labels,
and code clipped at the frame. Claude Docs gets there by having the model place
every SVG coordinate and then look at the result. Tend already has a drawing
system that places and routes for the agent. These decisions put that system
inside the doc.

## Decisions

Each line: the decision, then the alternative not taken.

1. **A doc is a page shape on the board.** The `html` kind stays, restyled.
   Several docs sit side by side, linked, with free board around them. Not
   "the board is one doc": that loses side-by-side pages, links and the canvas.
2. **A doc looks like a doc by default.** The page stylesheet sets a reading
   column (about 680 px, centred, with margins), a heading scale and a quiet
   metadata line (`tend-meta`). Code wraps and tables fill the column. The
   author's CSS still wins. Not "agents style each page": the PRs lead and this
   worker both shipped unstyled, edge-to-edge pages.
3. **A shape may be anchored to a doc element.** It gains
   `anchor: {page, element}`, where `page` is the html shape's id and `element`
   is an element id inside it. Its `x`/`y` are then measured from that
   element's top-left in page units, and it moves when the element moves:
   reflow, revision, or a resize of the page. Anchored and free shapes are one
   union; there is no optional bag. Not "board position": after a revision,
   marks would point at the wrong thing.
4. **A diagram is a region in the doc plus the shapes anchored to it.** The
   agent writes `<figure class="tend-board" id="flow"><figcaption>…</figcaption></figure>`
   in the doc, then adds rects, ellipses, diamonds, text and routed arrows in
   the same `board.patch`, each anchored to `#flow`. Tend makes the region as
   tall as its shapes' bounds plus a margin, and as wide as the column. Shapes
   keep their units and are never scaled to fit. A region grows down, never
   sideways; anything past the column edge is reported. Not Mermaid: it
   shrinks to fit and cannot be edited by hand. Not SVG widgets: the agent would
   place coordinates blind. Mermaid stays for automatic layout (ER schemas,
   large graphs, sequences) and gains the board colours as classes
   (`A:::accent`).
5. **The person edits anchored shapes with the board tools.** Move, resize,
   recolour, retype and re-route, as on the board. A moved shape keeps its
   anchor and stores its new offset. Dragging a shape off its region frees it:
   the anchor goes and the shape stays where it was dropped.
6. **Ink drawn over a doc anchors itself.** A pen stroke, arrow, box or text the
   person draws over a doc anchors to the innermost element with an id under
   its centre; an arrow anchors each end. Over no element with an id, it stays
   free. Not "always free": a circle around a row should stay on that row.
7. **When an anchor's element is gone, the shape stays put and the agent is
   told.** After a revision removes the element, the shape keeps its last
   board position, shows as unanchored, and `board.patch` answers
   `anchors: [{id, element, gone}]`. Not "delete it": the person's marks are
   never lost to a revision.
8. **The agent writes the text; the person comments and fixes labels.** The
   person edits a leaf element in place, meaning an element with an id and
   only text inside (a heading, a label, a table cell). Tend replaces that
   element's text in the page source, and the edit reaches the agent in the
   same batch as comments: `[tend board comments]` with `edited: {selector,
   before, after}`. Anchored shapes' words are edited as shape text is today.
   Not free collaborative editing: that needs an editor and merging with the
   agent's revisions, for a case nobody has asked for.
9. **What the person marks reaches the agent.** A comment, an edit or an
   anchored mark arrives with the element's selector and quoted text, so
   "circled row #3806" is something the agent can act on. Not "marks are
   decoration": the person draws to say something.
10. **The agent can look at a doc (last slice).** `board.look {board, page}`
    returns the page as the person sees it, in light theme, as a PNG, plus
    labels that overlap other labels or cross the column edge. Not first: with
    routed arrows and boxes that size to their words, most of what Claude needs
    its screenshot for is already handled by Tend.

## Slices

1. **Doc look.** Decision 2 plus the padding and wrapping fix (`5b5b97326`),
   and the `tend-pages` skill rewritten around a doc column, one accent, and a
   title that states the finding.
2. **Anchored shapes.** Decisions 3, 5 (move and free), 6 and 7:
   - the protocol and boards union;
   - `board.patch` validation;
   - the renderer reading element boxes through the page bridge's watched
     selectors;
   - the gone report;
   - the 2000-shape cap and its probe (12).
3. **Diagram regions.** Decisions 4, 11 and 13: the region sized from its
   shapes through the bridge, sideways scroll and the phone floor, the
   guidance switched from Mermaid to regions, and Mermaid palette classes.
4. **Label edits.** Decisions 8 and 9: the bridge edits a leaf in place, the
   daemon replaces the text by id, and the comments batch carries edits and
   marks.
5. **Look.** Decision 10.

## Rulings on the open questions (Brian, 2026-10-10)

11. **A region never shrinks on desktop; it scrolls.** If a doc is narrower than
    a region, the region keeps its size and scrolls sideways inside the column.
    A sideways swipe or shift-wheel over an overflowing region scrolls it until
    its edge, then pans the board. Vertical wheel and pinch stay the board's
    (BA-10). Not "report and overflow": the drawing must stay whole and
    reachable.
12. **The shape cap rises.** 500 shapes is too low once diagrams are board
    shapes. A board holds 2000 shapes inside the same 1 MiB. Anchored shapes
    count like any other. Slice 2 proves the number with the html-pages-many
    probe in WebKit (under 100 ms per frame, as BA-10). If the probe fails at
    2000, the cap is what passes, and the ticket says so. Not a separate
    allowance per region: one budget is one thing to learn.
13. **On a phone a region shrinks to a floor, then scrolls.** The person's board zoom still scales it like everything else. It scales down to
    fit the column until its smallest label would drop below 10.5 px on
    screen. Past that it stays at that scale and scrolls sideways as in 11.
