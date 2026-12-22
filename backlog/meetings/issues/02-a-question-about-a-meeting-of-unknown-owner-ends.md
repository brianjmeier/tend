ID: MEET-2
Status: backlog
Landed:
Type: bug
Created: 2026-12-22
Project: meetings

# A question about a meeting of unknown owner ends

**Why**: Tend keeps a meeting an earlier build saved when Fireflies does not
name its owner, and neither reads nor sends it. If that meeting has an open
question, nothing ends it: a meeting is dropped after 7 days only when no
question on it is open (`stale` in `toolkits/meetings/look.ts`). The question
stays, an answer is refused while the owner is unknown, and Tend asks
Fireflies about that meeting again every 10 minutes.

Found by reading. Only meetings kept before 0.0.23 can be in this state.

**What**:

- After the same 7 days, such a meeting is dropped and its question is closed,
  with words that say why.
- A meeting whose owner turns out to be the person's goes on as before.

**How to verify**:

- A kept meeting of unknown owner with an open question, on a controlled
  clock: after 7 days both are gone, and Fireflies is not asked again.
- The same meeting, named as the person's on day 6, is read and its question
  stays.
