ID: PULL-16
Status: done
Landed: 78f0d87154
Type: bug
Created: 2026-12-27
Project: pull-requests
Reports: a13c50115b7697671568d17ecea69bdf775cff1aa94ddd8fb56f4de20bda9b83

# A yes is asked in the garden its change is in

**Why**: A garden's graph can say a change waits for the person while the
card that answers it is only in the garden above. Build and land looks as
the head of the garden, and a head stands in the garden above its own, so
its card went there. The change's Fixer then found a card open and raised
none. When the Fixer looked first, the card was in the right place.

**What**:

- The card is in the garden the change's Tendy stands in now, or, with
  nobody on the change, the garden the change is kept in. It does not
  matter who looks first.
- A look that finds the card in another garden closes it there and asks in
  the right one. Two looks at once leave one card, also when they come
  from two gardens. A card being answered stays, and no second is raised.
- A garden that cannot ask there leaves a card open elsewhere alone, and
  with none open asks in its own, so a change that waits for the person
  always has a card.
- Who may answer, and what lets a change merge, stay as they were.

**How to verify**:

- In a garden inside another, the head looks first, then the Fixer, then
  the head again: one card, the same one, in the inner garden.
- Leave a card in the outer garden, as an earlier version did. Either look
  moves it down.
- End the Fixer: the card stays, and the person's yes closes it.
- Move the Fixer to another garden: the card goes with it.
- Checks start again: the cards in both gardens close.
- Look from two gardens at once, either first: one card, in the change's
  own garden when it is one of the two.
