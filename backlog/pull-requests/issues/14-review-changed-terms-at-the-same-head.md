ID: PULL-14
Status: done
Landed: d29f6754aa
Type: bug
Created: 2026-12-26
Project: pull-requests
Reports: fc9b81eb271043b1815d78bf79eab0e3bdd35233d854a8c52ffcf9dcb41fbb69

# Review changed terms at the same head

**Why**: A Reviewer can ask for stronger proof without asking for a code
change. A Fixer can provide it at the same commit, so waiting for a push
would leave that change stuck.

**What**:

- When the terms a Reviewer asked to change are replaced and the proof is
  in, the next look sends that Reviewer one new round at the same head.
- The verdict on the earlier terms never answers the new round. A manual
  change stays manual, and older holds still apply.
- Each review round keeps the verification terms assigned to it. A retry
  recovers that round. Reviews at the same commit name their round, so a
  later verdict only answers the assignment it was made for.

**How to verify**:

- A Fixer takes a change, gets findings, changes only its agreement and
  shows the new proof. The Reviewer receives it once, even across restart.
- Unchanged terms, a missing proof and an unanswered review each start no
  round. The Fixer sees which proof is owed. A later push needs proof at
  the new head and gets one review.
- Restart between assignment and recording, change the terms again and
  check that only a verdict on the new terms can release the draft.
