ID: AFTER-149
Status: wontfix
Status was: todo
Type: task
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# What the small-fixes batch leaves

**Joined into AFTER-133** (What the look at 0.1.23 in the real app found) on 4 Dec. Its items are carried there; this file stays as the record.

**Why**: 30 Nov (FD-R300): the code review and the design look of the small-fixes batch (AFTER-31, AFTER-32, UPK-505) left these as "may wait".

**What**:

- A Tendy that is gone is named three ways ("a Tendy no longer listed", "a Tendy", "a Tendy no longer here") by three lookups; the fallback in the compose root has no test. One owner of "the name of a Tendy, or the words for one that is gone".
- The kept-call sentences still show a kept address with its raw id.
- Four other reports of a hook that runs when a Tendy ends, and the far machine's refusal text, still carry raw ids.
- On a phone the line that leads to an ask never shows; its 44 px height rests on a test of a class name. The line names the question and not where it goes. Talk keeps a search of the page as a fallback to find the ask.
- Ages read "10m" on one card and "Silent 18 min" on the next.
- The corner notice's height is proved by shots, not by a test; nothing on a phone shows that a long question scrolls but the line cut at its edge.
- No test covers the tunnels line in Health when only some ports fail to close.

**How**: The first three are one pass over the words a person reads about a Tendy that has ended. The rest go with the next pass on asks in Talk.

- 4 Dec: joined into AFTER-133. Brian, 4 Dec: "Merge the 16 into 9."
