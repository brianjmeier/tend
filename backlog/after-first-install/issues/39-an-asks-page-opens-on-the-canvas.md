ID: AFTER-39
Status: done
Type: feature
Created: 2026-11-28
Project: upkeep
Blocked by: FRAME-23
Spec: [After the first install](../spec.md)

# An ask that names a page cannot take you to that page

**Why**: An ask can name a page as its argument. Its second press was taken out before main because a tab could not open on a region. Brian, 28 Nov: "Yes, after the canvas".

**What**: Such an ask's card gets a press, with its glyph and whole words, that opens the asker's garden with the canvas moved to the region showing that page.

**How it is proved**: A page test: pressing it opens the garden and the region is in view and outlined.

**Ref**: Question 34; FD-R112; BNC-04.

## Comments
2026-11-28: waits for the canvas.
2026-11-29: built (FD-R175, FD-R180). An ask can name a page of its own garden again (one field back on the wire; only the ask tool can set it, and a region that holds no page of the asker is refused). Its card, the garden's Decision and the bubble offer "Show <the page's name>" (tooltip "Bring <name> into view on <asker>'s canvas"), which opens the asker's garden and brings that card into the open part, marked as a card link marks it, at the zoom the garden opens at when the canvas was below what can be read. It steps a bubble that covers the whole canvas down first. It works on the phone. It is absent when the ask names no page, the page is gone, or the asker draws no canvas (Home's own ask). A wish to show a card is dropped when the garden is left. Decided by the fixer: whether a board draws a canvas is read from its description (the other way, a flag on the board, would move the wire). Not looked at by eye. On `brian/next-line` (whole suite green at `4687d15322`), not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
