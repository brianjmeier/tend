ID: BOARD-06
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-12-01
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# On a phone a card's bar covers its head, and two cards of one page both ring

**Why**: Seen on 1 Dec in the commenting lane's phone pictures, with comment mode off. Both are main's, not that lane's.

**What**:

- A selected card's bar of presses falls back to the card's top corner when a phone has no clear spot beside it, and there it covers the end of the card's head, so its words are cut ("Thistle drew thi"). The head's words stay whole: the bar stands where it covers no words.
- Two cards that draw the same page share one selection key, so selecting one rings both. Only the card that was pressed is selected.

**How**: The fallback is `barBeside` in `apps/app/src/descriptions/parts/conversation/seen.ts`; the ring is `SELECTED` in `apps/app/src/descriptions/card.tsx`, keyed by `keyOf([tendy, about])`. A test for each first: at 390 px a selected card's head is not covered by its bar; with two cards of one page, a press on one selects one.

**How it is proved**: Pictures at 390 px with touch, one card selected among two that draw one page.
