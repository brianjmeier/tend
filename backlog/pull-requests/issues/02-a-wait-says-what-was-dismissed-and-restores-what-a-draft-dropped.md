ID: PULL-2
Status: backlog
Landed:
Type: bug
Created: 2026-12-22
Project: pull-requests

# A wait for a review says when the approval was dismissed, and gives back what the draft made GitHub drop

**Why**: A pull request can wait for one person's review (`review: <login>`),
and the wait ends on an approval or a change request
(`toolkits/pr/blocks.ts`). Two cases leave it behind without a word:

- The person approves, and the approval is dismissed before Tend reads it, as
  GitHub does by itself after a push on some branches. The wait rightly goes
  on, but still says only that it waits for them, so nobody asks them again.
- GitHub refuses to take the pull request out of the merge queue or to turn
  auto-merge off, so Tend makes it a draft (`toolkits/pr/owed.ts`). GitHub may
  then drop its queue place or auto-merge by itself. Tend did not take them
  away, so it does not give them back once the wait ends.

**What**:

- While it waits, the pull request says the approval was dismissed, and the
  Tendy that set the wait is told once to ask for the review again.
- What GitHub dropped because of Tend's own draft counts as taken out by
  Tend, with the way it merged, and is restored under the same rules.

**How to verify**:

- An approval dismissed before the look: the wait stands, its line says so,
  and its setter has one letter after several looks.
- A pull request in the merge queue whose dequeue is refused becomes a draft
  and leaves the queue; after the approval it is ready and merges by itself
  again.
- `toolkits/pr/holding.test.ts` still passes, with the queue refused row
  restored after an approval.
