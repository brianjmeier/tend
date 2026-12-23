ID: COMP-7
Status: done
Landed: b81654de0
Type: bug
Created: 2026-12-23
Project: companion

# Stop holds when Tend restarts

**Why**: The person presses Stop on the bar while a Tendy uses their Mac. Stop
is kept only in memory (`toolkits/computer/mac.ts`), so once Tend restarts or
updates, the Tendy can use its allowed apps again before the person has
written to it.

**What**: Keep Stop on the Mac until the person writes to that Tendy again, as
it holds now while Tend runs.

**How to verify**: press Stop, restart Tend, and let the Tendy try again: it is
refused, and told that the person stopped it. After a message from the person
it can go on.
