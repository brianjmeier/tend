ID: ROLE-3
Status: done
Landed: 9f59e9bf6
Type: refactor
Created: 2026-12-18
Project: roles

# The review draft check reads through the one Reader

**Why**: ROLE-1 made `toolkits/reading` the one Reader, so that no toolkit keeps its own read-one-answer-one machinery. Reviewers shipped a few hours later with a copy of it: `draft-checks.unread` and `draft-checks.judge` over `reviewers.unread` and `reviewers.judge`. The copy has its own `Draft.shown`, its own "not the finding last showed you" refusal, and a Reader-failure check (`reviewers/checking.ts:64-69`) that repeats `reading/index.ts:100-104`. After ROLE-2 it would also be the only Reader still reading one item at a time.

It is not a rename. The check needs four things `reading` does not do today:

1. **Takeover chosen by the assigner.** When a key has no Reader yet, `reading.assign` takes over any Reader under the same parent (`reading/index.ts:168-175`, `:199-200`). The checker shares the Reader role (`reviewers/index.ts:55`). So a Reader the Reviewer started for its own work would become the checker. `tandem.test.ts` requires that such a Reader "is left alone".
2. **One start per draft.** The checker starts once per link, head and round (`checkerKey`, `reviewers/index.ts:1127`, `once` at `:1132`). If that start has already ended, the draft is held with `CHECKED_BEFORE` (`:1138-1142`). `reading` makes a new id for every start (`:140`, `:201`), so it would start a fresh Reader instead.
3. **Failure seen without an assign.** Reviewers checks its Reader on every pass (`readerNow`, `dueOf`, `:1210`, `:1243`). `reading` reports `failed` only in the answer to an `assign`.
4. **Ended by the assigner's rule.** `checkerOver` and `heldStarting` end the checker when its draft posts, drops or is held (`:1218-1231`). `reading` ends a Reader only on an empty assign by its parent.

The 15-minute limit (`CHECKED_WITHIN_MS`) counts from when the check started, not from the last verdict (`checking.ts:77`). It stays reviewers' own rule.

**What**:

- **`reading.assign` gains, as required fields:**
  - `adopt`: `"any"` takes over a Reader under the parent, as today. `"none"` always starts its own.
  - `once`: the assigner's key for the one start this assignment may have. Starting it again after that Reader ended answers `unstarted` with why.
- **`reading.reader({ key })`**, called only by toolkit code, answers `{ reader, state }` for a key without assigning. This lets reviewers' listener see a failed or silent Reader on every pass, and `reviewers/checking.ts` stops judging Reader states itself.
- **Reviewers**:
  - The check assigns its findings with `reading.assign`. The key is the link, head and round (`checkerKey`). `adopt` is `"none"` and `once` is the same key. Each item's words and cited lines are rendered as `reviewers.unread` renders them today, and asks is today's checking skill.
  - Its `then` is `reviewers.checked`, called only by reading. It keeps verdicts on the draft in one write, is safe to call twice, and answers `gone` for a draft that moved on.
  - When a draft posts, drops or is held, reviewers empties its key, which ends the Reader.
  - The following are removed: `toolkits/draft-checks`, `reviewers.unread`, `reviewers.judge`, `Draft.shown`, `checkerStart`, `readerFor`, `checkerOver`, `heldStarting`, `checkerClaim`, the Reader-state judging in `checking.ts`, and the copies of `notShownWords` and `ONE_SENTENCE` in `reviewers/words.ts`.
- **Behaviour stays the same**: one checker per draft head and round, never one the Reviewer started itself, held for the person on failure, silence, the 15-minute limit or a start that already ended, and posted once every finding is judged.

**Decisions** (ruled 2026-12-18: the first option in each):

- **D1. Order with ROLE-2.** (a) ROLE-2 first, then this ticket on top of batched reading. (b) This first. Lean (a). ROLE-2 is where the measured cost is, and it does not touch draft-checks. Doing this first would move the check onto one-at-a-time reading only to change it again.
- **D2. How `reading` learns the start rule.** (a) The two required `assign` fields above. (b) Reviewers keeps starting its own checker and hands its id to `reading.assign`. Lean (a). With (b), two toolkits would each own part of who reads, which is the split ROLE-1 removed.

**How it is proved**: the `toolkits/reviewers` tests (`tandem`, `guarding`, `hold`, `index`) keep their scenarios through `reading`, with the same holds, posts and drops. That includes the Reader the Reviewer started itself being left alone, and a second start for the same draft head being held. `toolkits/reading/index.test.ts` covers `adopt: "none"`, `once` refusing a second start, and `reading.reader`. `toolkits/draft-checks` is gone. `roles/openings.test.ts` and `roles/texts.test.ts` show one pair of Reader tools.

## Comments

- 2026-12-22: Checked against main and closed. Why, and its line numbers, describe the code before this change: `toolkits/draft-checks` and the reviewers' own reading are gone, and `reading` does all four things.
