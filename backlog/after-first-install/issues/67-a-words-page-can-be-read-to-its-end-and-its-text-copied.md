ID: AFTER-67
Status: ready-for-agent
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
