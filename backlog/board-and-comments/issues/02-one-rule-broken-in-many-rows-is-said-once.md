ID: BOARD-02
Status: needs-triage
Type: bug
Created: 2026-12-03
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# One rule broken in many rows is said once

**Why**: Seen in Brian's Reviewers garden on 3 Dec (he asked for that conversation to be read). The Gardener wrote a table on its board with a state of more than three words in every row. `board.note` refused it, rightly, and said the whole rule once per row: "a state is at most 3 words, as "waits on you", and the state in row N holds M: put longer words in a cell without a tone", again and again. It was refused a second time the same way. The board names every fault of a call at once since AFTER-09, which is right; saying one rule many times is noise a Tendy pays for and can miss the next fault in.

**What**: When the same rule is broken in several places of one call, the refusal says the rule once and then the places, as "rows 1, 2 and 4 hold 5, 6 and 4". Different rules still each get their sentence.

**How**: The words are built per place in `packages/kit/src/given.ts:53`. Group the faults of one call by rule where they are joined, not in each part. Read AFTER-09 first: this must not undo naming every fault at once.

**How it is proved**: A test of `board.note` with a table whose every row breaks the state rule and one cell that breaks another: the refusal holds the state rule once with every row named, and the other rule.

- 3 Dec, 10:43: filed from the conversation he asked to be read.
