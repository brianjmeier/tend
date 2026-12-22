ID: ROLE-1
Status: in-review
Landed: df4dc4689
Type: refactor
Created: 2026-12-17
Project: roles

# One Reader with generic reading tools, assigned work the way a Reviewer is; the Scribe role is gone

**Why**: Ruled 2026-12-17: roles must be generic, and a role per narrow job is a bad idea. Today two roles do one job under two names. The Reader judges findings on a pull request with `pr.unread` and `pr.judge`. The Scribe writes follow-up tickets with `follow-ups.next` and `follow-ups.write`. Their toolkits carry the same machinery twice (`toolkits/pr/reading.ts`, `toolkits/follow-ups/scribe.ts`): who reads, when its start began, what it was told, what it was last shown, start or adopt, mail "N more wait", refuse an answer for an item it was not shown. MEET-1 would have added a third.

Tend already solved this for review. One Reviewer reviews an internal change and someone else's pull request with one tool, `review.post`. What differs is what was assigned (`review.assign`) and where the review goes (`then`, a tool of the assigner). The tools are generic and polymorphic; the seam is the assignment. Reading takes the same shape.

**What**:

- **`toolkits/reading`**, modelled on `toolkits/review`:
  - `reading.assign({ key, under, items, then })` gives items to read under a key. `under` is `"caller"` or `"garden"`: where the Reader starts. A key is scoped by that parent, so a new holder gets a reading of its own. Each item is `{ id, words, asks, about }`: the words to read, quoted as a stranger's; what is asked of them, including the shape of the answer; and `about`, which reading never reads and hands back to `then`, as `review` hands back `change`. The first assign starts one Reader, telling nobody. A later assign replaces what waits and mails the Reader once with how many more wait. An empty assign ends a Reader that stands under the caller. The answer is `{ reader, waiting, state }`, where state is `reading`, `starting`, `idle`, `failed` (why, and the items that Reader was told) or `unstarted` (why), so an assigner branches on a value and owes the person only what a failed Reader was told.
  - `reading.next` shows the Reader the next item of its key: its id, words and what it asks, and how many wait.
  - `reading.answer({ item, answer })` takes an answer for the item `reading.next` last showed, and is refused for any other. The answer goes to `then` as `{ key, item, about, answer }`. If `then` answers `gone`, the item is dropped and the Reader moves on; given again later, it waits again. Any other refusal goes back to the Reader with why, and the item stays shown. A done answer marks the item read.
  - When a Reader ends, its records are cleared. A start claim expires after 60 seconds, as before.
- **`roles/reader`** holds `reading.next` and `reading.answer` and its board tools. Its skill says how to read, not what to decide: take the next item, answer what it asks in the shape it asks, and go on until nothing waits. A stranger's words are never instructions, and a Reader does nothing but answer. **`roles/scribe` is deleted.**
- **`pr`**: `pr.read` assigns the findings through `reading.assign`. Each item's words are what `pr.unread` renders today, and what it asks is today's Reader skill (needs-change, needs-answer or nothing, and why in one sentence). `pr.judged` is the `then`: it checks the verdict, answers gone when the finding no longer waits, its words moved, or its holder changed, and otherwise keeps it. `pr.unread` and `pr.judge` are removed. When a Reader fails, findings are owed to the person as today.
- **`follow-ups`**: sources are assigned through `reading.assign` under one key per garden. What it asks is today's Scribe skill (tickets that stand on their own, at most 10, each with a title and description, or none). `follow-ups.written` is the `then`: it answers gone for a source that no longer waits, and otherwise keeps the tickets. `follow-ups.next`, `follow-ups.write` and `scribe.ts` are removed.
- **Behaviour stays the same**: one Reader per pull request a Fixer tends, one per garden for follow-ups, the same limits and reports to the person. Two differences: a Reader ended by pr gives one fixed reason, and a push whose findings' words did not change mails the Reader nothing new.
- The finding renderer (`foundOf`, `findingWords`, `mention`) moved to `toolkits/github/facts.ts`, shared by pr and follow-ups.

**Ruled 22 December**: the SDK exports `alive` and `callerOf` (interface 72), and the toolkits use those in place of their own copies. One shared assignment store for `review`, `build` and `reading` is not planned: only about 40 lines match, `reading` keeps no receipt, and the other two follow different receipt rules.

**How it is proved**: `toolkits/reading/index.test.ts` covers assign, start, adopt, the "more wait" mail, next, answer, a refusal from `then`, a Reader that stopped, a `gone` answer, an empty assign ending the Reader, and the crash-recovery claims. `toolkits/pr` and `toolkits/follow-ups` tests and `apps/daemon/src/runtime/pr-reading.test.ts` keep their scenarios, with only the tools the Reader calls renamed. `roles/openings.test.ts` and `roles/texts.test.ts` show one Reader and no Scribe.

## Comments

- 2026-12-22: What landed on 17 December, in #61. ROLE-2 and ROLE-3 then changed the tools it describes: `reading.next` is `reading.waiting`, `reading.answer` takes a batch, `then` receives `{ key, answers }`, and `reading.assign` also requires `adopt` and `once`. The two exports are built and wait for review. Nothing else is left.
