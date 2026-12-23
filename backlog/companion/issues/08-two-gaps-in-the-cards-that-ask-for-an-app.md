ID: COMP-8
Status: backlog
Type: bug
Created: 2026-12-23
Project: companion

# A toolkit's mistake about a closing card is told at once, and short-lived helpers cannot keep putting up cards

**Why**: Two gaps are left in the cards that ask for an app.

- A toolkit may name a call that runs when its card closes because someone it
  was for has ended (`whenGone`). Only the calls of the card's options are
  checked when the card goes up (`packages/tend/src/tend.ts`). A misspelled
  call, or one of another toolkit, is refused when the card closes. Those who
  wait then hear nothing, and only the log says so.
- A card closes when the Tendy that raised it ends, and that is no answer from
  the person. A Tendy that starts one helper after another, each of which looks
  at the app and ends, puts up a new card every time
  (`toolkits/computer/allow.ts`).

**What**:

- Check the call in `whenGone` as the calls of the options are checked, and
  refuse the card with the reason.
- Keep one garden from asking for the same app again and again through helpers
  that end. Nothing is ruled yet: the card could pass to another Tendy that
  waits, or the garden could rest before it asks again.

**When to take it up**: the first when a second toolkit uses `whenGone`. The
second when a person sees the same card come back without having answered it.

**How to verify**: raise a card whose `whenGone` names a call that does not
exist, and one that names another toolkit's: both are refused at once. Start
ten helpers in a row that each look at an app nobody allowed and end: the
person is not shown ten cards.
