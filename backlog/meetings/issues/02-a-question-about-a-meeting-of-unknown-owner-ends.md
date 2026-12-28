ID: MEET-2
Status: done
Landed: 85d8b678e6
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

**What was done**: once such a meeting is older than 7 days, a look drops
Tend's own copy and closes the question, with words that say why, when
Fireflies answers that it names no owner or that it does not find the meeting.
If Fireflies names the person, the meeting and its question stay.

A refusal that says nothing about the meeting (the key, the request rate, the
server, or no connection) keeps both, and the next look asks again. Tend
counts these refusals once the meeting is older than 7 days and drops it at
the 1,008th, which is a week of looks.

**Not checked**: a real Fireflies key, or an installed Tend. The error codes
are the ones Fireflies' API docs list. The tests show that the question is
closed, not the words it is closed with, because the test garden does not
record them.
