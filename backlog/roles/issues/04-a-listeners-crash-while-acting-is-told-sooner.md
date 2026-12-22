ID: ROLE-4
Status: backlog
Landed:
Type: bug
Created: 2026-12-22
Project: roles

# A listener that crashes while it acts tells its Tendy sooner, and once

**Why**: A listener from a role or a toolkit now tells its Tendy of a passing
failure after three in a row, so one missed look wakes nobody. A crash while
it acts (`then`) counts the same way, though part of its work may be done and
the next look seldom repairs it. For a listener that looks every 15 minutes
that is about 45 minutes. The count is kept in memory, so a restart starts it
again (`apps/daemon/src/listeners/index.ts`).

Telling every such crash at once is not enough by itself: a look that finds
nothing clears what was told, so a listener that crashes only when it has
something to do would send a letter for each crash.

**What**:

- A crash while acting is told at the first one.
- It is told once until that listener has acted without crashing, whatever
  the looks between find.
- A restart of the daemon neither forgets that it was told nor tells it again.

**How to verify**:

- A toolkit listener whose act always throws, with looks between that find
  nothing: one letter, on the first crash, and none after a restart.
- An act that then works, and later throws again: a second letter.
- A look that misses once still wakes nobody.
