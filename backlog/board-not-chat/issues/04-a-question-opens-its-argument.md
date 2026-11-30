ID: BNC-04
Status: in-review
Type: task
Created: 2026-11-24
Blocked by: BNC-03
Spec: [A board, not a chat](../spec.md), built by [the plan](../plan.md) as ASK-3

# A question opens the page that holds its argument

**Why**: The withdrawn option was argued with measurements, which do not fit on a card. A page you comment on by element is built; nothing links a question to it, so the person scrolls for the reasons.

**What**: An ask, raised or revised, says where its argument is: nowhere, or a region of the asker's board holding a page. The card offers "The argument", which opens the asker's tab on that region. An ask naming a region with no page is refused.

**How it is proved**: the card opens the page on the asker's board, also for an asker on another machine. `apps/daemon/src/asks/index.test.ts`, a test beside `apps/app/src/regions/ask-card.tsx`, and a demo.

**Ref**: `toolkits/board/index.ts:60-68`, `:113-143` (pages and threads), `apps/daemon/src/machines/listings.ts:107` (pages are listed across the link).

## Comments
- 2026-11-28: Taken out of brian/night-asks after review. Its press opened the asker's tab, the same as the card's Open press, so the card offered two presses that did one thing, and the page it named was never reached. It needs a tab that can open on a region first: a region on the `tendy` case of `Subject` in `packages/protocol/src/view.ts`, which the board scrolls to when the tab opens.
- 2026-11-29: back, with AFTER-39: the argument is on the wire again and its press now does something of its own, bringing the named page's card into view on the asker's canvas. On `brian/next-line` (whole suite green at `4687d15322`), not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
