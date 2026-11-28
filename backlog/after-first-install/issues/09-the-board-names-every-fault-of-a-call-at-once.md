ID: AFTER-09
Status: needs-triage
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [After the first install](../spec.md)

# The board names every fault of a call at once

**Why**: On 27 November a Gardener on Haiku 5.5 was asked to draw something on its board. Four tries of `board.add` each came back with one new fault (the column counts from 1; the row counts from 1; the source is not one the board knows; the source needs a `drawing` value), and it never drew. While Safety could not start a reviewer each try also cost a press from the person.

**What**: A refused `board.add` names every fault of the call in one answer, and the tool's own description says what a column, a row and a source may be, so a small model gets it right on the first or second try.

**How it is proved**: A test that a call with three faults is answered with all three; a Tendy on the smallest model the fixtures name drawing on its board within two tries.

**Ref**: `toolkits/board/index.ts`.

## Comments
