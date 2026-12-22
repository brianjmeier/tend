ID: ROLE-2
Status: landed
Landed: ca38c9069
Type: refactor
Created: 2026-12-18
Project: roles

# A Reader sees everything that waits and answers it in one call

**Why**: A Reader pays one model round trip per item. `reading.next` shows one item, `reading.answer` is refused for any item but that one, and the next item cannot be seen until the last is answered. Fourteen findings on a pull request cost about 15 round trips, and each one sends the whole conversation again. On the devbox, 18 December 2026, across 5,536 Claude Code and Pi transcripts:

- Tendies made about 64,000 Tend calls in 36,000 round trips.
- About 6,800 round trips sit in runs of five or more back-to-back Tend calls. About 4,600 of those are the same two steps repeated: show one finding, judge it.
- `pr.unread` and `pr.judge` alone make about 15,400 calls, a quarter of all Tend calls. The devbox build predates ROLE-1; on main the same loop is `reading.next` and `reading.answer` assigned by `pr.read`.

A code-mode program cannot batch this away. Each verdict needs the model to read its item first, and the tools hide the next item until the last is answered.

The review draft check (`draft-checks`, over `reviewers.unread` and `reviewers.judge`) is a second copy of the same loop. Moving it onto `reading` is ROLE-3. It is not a rename (see there), and this ticket does not touch it.

**What**:

- **`reading.next` becomes `reading.waiting`**: `{ items: [{ item, words, asks }], more }`.
  - It returns the waiting items in order, up to 48 KiB of words, and always at least one, even when that one alone is larger. `more` counts the items left out.
  - It leaves out items whose answer is still being received.
  - `shown` becomes the list of ids it returned. It is worked out from the record inside the store update, never from a copy read before it.
- **`reading.answer({ answers: [{ item, answer }] })`** takes answers for any of the shown items, in any number.
  - An item that was not shown, or is still being received, is refused on its own with why. The others go on.
  - The receiving guard is per item: `receiving` is a list of `{ item, at }`.
- **`then` receives the batch once**: `{ key, answers: [{ item, about, answer }] }`, and answers per item `kept`, `gone` or `refused` with why.
  - An item `then` leaves out of its answer stays waiting.
  - A `then` that refuses the whole call leaves every item waiting, except a whole-call `gone`, which drops every item in it, as one `gone` did before. So every `then` must be safe to call twice with an answer it already kept: it answers `kept` again and changes nothing.
  - `pr.judged` checks every verdict, fetches the pull request once and keeps the whole batch in one record write. `follow-ups.written` and `meetings.sorted` take the list and handle each item as today, since their items come from different sources.
  - The answer to `reading.answer` is `{ answered: [{ item, kept | gone | refused, why }], waiting }`, so the Reader answers again only what was refused.
- **The Reader's skill** (`roles/reader`) says: read everything waiting, answer each item what it asks, send the answers together, answer again what was refused, and go on until nothing waits.

**Decisions** (ruled 2026-12-18: the first option in each):

- **D1. How much one `reading.waiting` returns.** (a) Up to 48 KiB of words, always at least one item, with a `more` count. (b) Every waiting item, unbounded. (c) A fixed number of items. Lean (a). A finding's cited lines vary in size, and a meeting item is a whole transcript, so a byte bound fits better than a count. One call still covers a typical review.
- **D2. Partial answers.** (a) Answer any shown items, and each is kept or refused on its own. (b) All or nothing: one bad verdict refuses the batch. Lean (a). Today a bad `why` refuses one item and the Reader fixes that one; (b) makes it redo all of them.
- **D3. Reading each item on its own.** Batching invites skimming. (a) Batch, with checks that each answer stays tied to its own item: each item keeps its own asks, `pr.judged` still requires a one-sentence why, and the verdict mix is measured before and after (share of `nothing`, share refused). (b) Keep one-at-a-time. Lean (a), with the measurement deciding whether it stays.
- **D4. Name.** (a) Rename `reading.next` to `reading.waiting`, since it no longer shows one item. (b) Keep `reading.next`. Lean (a).

**Expected effect**:

- A pull request's n findings go from about n + 1 round trips to 2, plus one more per refused answer.
- `pr.judged` fetches the pull request once per batch instead of once per finding.
- It closes a hole that exists today. While a `then` call is still running, the answered item stays in `shown` and still sits first in `waiting` (`reading/index.ts:265`, `:289`). Models often send `answer` and `next` in the same message, so a `next` during that window shows the answered item again. The Reader's next answer to it is then refused with `NOTHING_SHOWN`. Leaving out items being received, and working out `shown` inside the update, close the hole.

**How it is proved**:

- `toolkits/reading/index.test.ts` covers:
  - one `reading.waiting` returning every item under the bound, `more` above it, and one item larger than the bound;
  - a batch where one item is kept, one is gone and one is refused, with only the refused one left waiting;
  - an item `then` leaves out;
  - a `then` that refuses the whole batch, and the same batch sent again keeping nothing twice;
  - an answer for an item not shown;
  - `waiting` sent while `answer`'s `then` call is still running.
- `pr` tests cover one batch of verdicts kept in one record write and one pull request fetch. `follow-ups` and `meetings` tests send their answers as a list.
- `apps/daemon/src/runtime/pr-reading.test.ts` keeps its scenario and ends with one `reading.answer` call.
- After release, rerunning the devbox count (`tendcalls.py`, `shapes.py`) shows the show-judge pairs gone from the long runs.

## Comments

- 2026-12-22: Everything under What is on main (#123). ROLE-3 has since moved the review draft check onto the same Reader, and the hole under Expected effect is closed. Each receiver (`pr.judged`, `follow-ups.written`, `meetings.sorted`, `reviewers.checked`) now has a test that the same answer sent again is answered kept and changes nothing.
- Left: the devbox count after the release, with the share of `nothing` and of refused verdicts. D3 lets that measurement decide whether batching stays, so this closes once it is read.
