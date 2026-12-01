ID: AFTER-67
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A words page can be read to its end, and its text copied

**Why**: So that a link in a words page opens in the real WebKit view, a words page on the canvas never takes the pointer or the focus (FD-R161). Three things went with that: a page taller than the card's cap (4,000 px) cannot be scrolled inside, so what is below the cap cannot be reached; text in the page cannot be selected or copied; there is no hand cursor over a link.

**What**: First, whatever a Tendy drew can be read to its end: a words page's card is as tall as its page, or the rest is reached some other plain way (the canvas already pans). Then, if cheap: text can be copied (a "Copy the page's words" press on the card's bar would do), and the pointer shows a hand over a link (the app already finds the link under a point).

**How it is proved**: A page test with a words page taller than the cap: its last line can be brought into view. A test of the copy press, if built.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-point-REPORT.md`, "Review fixes"; `apps/app/src/descriptions/region-kinds/page-frame.tsx`; FD-R161.

## Comments
2026-11-29: filed from the fix round of select and the bar on the canvas line (FRAME-27).
2026-11-29: built (FD-R172): a words or scripted page is drawn to its last line, 720 px wide at most, up to a ceiling of 40,000 px. A page past the ceiling, or one that grows with its own frame, is held with a press "Show the rest of <name>"; each press shows at most 40,000 px more, and a size a scripted page posts goes through the same hold. A selected words or markdown page's bar copies its words ("Copy the words of <name>"; a refusal reads "The words of <name> were not copied: <reason>."). The pointer is a hand over a web link in a selected words page. Text still cannot be selected by dragging. A scripted page that appends equal rows is falsely held (left). A look in the real web view must confirm a 40,000 px card pans and zooms without blank tiles. On `brian/next-line` (whole suite green at `aa6d8a1a41`), not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
