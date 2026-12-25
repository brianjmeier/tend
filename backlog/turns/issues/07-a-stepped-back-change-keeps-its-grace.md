ID: TURN-7
Status: backlog
Landed:
Type: bug
Created: 2026-12-25
Project: turns

# A change that stepped back keeps its grace, also when another Tendy took it over

**Why**: A change past the step-back limit goes back to its garden's head,
whose promise rests for half a look after the letter went out. The time of
the letter is kept under `verdict/`. Five small gaps were left when that
landed.

**What**:

- A change that was taken over saves its time under a longer key than the
  one it is read from, so its head gets no grace. It can also read the time
  of the same Tendy's own change. The record's own key serves both
  (`toolkits/build-and-land/index.ts`, `changeOf`).
- When the grace is over, a Builder that is only between two turns reads
  idle, and a look at that moment drops the head's promise.
- A released version from before this doesn't know the `verdict/` keys, so
  after going back to one, a small number for each such change can stay
  behind.

**How to verify**:

- A taken-over change past the limit: the head's promise holds through the
  letter's own look, and a second change of the same Tendy keeps its own
  time.
- A test fails when the time isn't saved for a review of a replaced head,
  and one when a head's end leaves its `verdict/` keys.
