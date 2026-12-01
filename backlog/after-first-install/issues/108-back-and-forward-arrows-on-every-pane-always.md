ID: AFTER-108
Status: done
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Back and forward arrows on every pane, always

**Why**: 30 Nov, using 0.1.22: "another thing I noticed missing...back and forth history arrows. They are not always there like they were before Gardens. Check the old code." The old app drew two arrows leading every pane's tab strip, and in the page header on a phone. Today each pane still keeps its trail and ⌘[ and ⌘] walk it, but nothing was found on main that draws the arrows.

**What**: Every pane shows its two arrows, always, in one place that is the same whatever the pane shows and whether or not its tab strip is drawn, wide, narrow and on the phone. A press does what its key does, through the same code. At an end of the trail the arrow stays, visibly unable. Each tells where it lands and its key.

**How it is proved**: Tests on what is drawn and where a press lands, at a trail's start, middle and end, with a step that skips something gone. Looked at with one tab, several tabs, two panes and at 380 px, light and dark.

**Ref**: FD-R242. Old code: `packages/kit/src/panes.tsx` on `backup/main-before-gardens`.

## Comments
- 2026-11-30: Built on brian/nav-arrows: every pane leads its top row with Back and Forward, which say where they land and walk the trail as ⌘[ and ⌘] do; on a phone the pair stands in the top bar beside Gardens and Jump (kit part Steps), and the pane keeps no row for it. Seal green.
- 2026-11-30: After review: on a phone Back at the trail's start away from Home goes Home; the arrows are the app's one glyph press; with no tab strip only the arrows stand over the page (seal rule 30); archiving a garden takes it off every trail. Seal green.
- 2026-12-01: Rebased onto main afe5f622cd with nothing dropped (main draws no arrows); kit.ts and the kit page's imports settled beside Columns, Answered and the page book; every commit passes check-types and the lane's test files are green; the fix round still wants a review; the phone's own back gesture is left to its own ticket.
- 2026-12-01: Second review's rulings: Back to Home on a phone keeps the tab you were on in a full trail; with no strip the arrows float on every screen and the head's row starts to their right at main's height; seal rule 30 measures every size with the head's edge probe; one record per screen kind for where the arrows stand and what lies behind the start, and a pane asks it. Rebased onto 94daf2779c.
- 2026-12-01: on main at 42400131d5, reviewed twice by agents that did not build it; how its suite was read is FD-R385. To see in the real window after the next install.
