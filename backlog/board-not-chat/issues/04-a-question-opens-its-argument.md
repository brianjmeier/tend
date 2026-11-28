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
- 2026-11-28: built. messages.ask and messages.revise take a required argument, kind none or kind page with a region; a region holding no page of the asker's is refused naming board.page, in the daemon and the fake. The card and the Decision (off the asker's own tab) offer "The argument" with a file glyph, which opens the asker's tab; the tab has no way yet to scroll to one region, so it opens the board whole.
