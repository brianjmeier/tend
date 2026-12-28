ID: TURN-3
Status: done
Landed: 2bcbbcd378
Type: bug
Created: 2026-12-24
Project: turns
Reports: 1c2ba58264a1fb6228f1765256d67d0b534f3c734e6205f81dfa8c14d71eb922

# A Tendy rests until a time the person gave

**Why**: A Tendy that owes work may rest only on a condition: a ticket or
pull request it waits on, a review, an open ask, or work a tool promised to
mail back. A time is none of them. A Fixer whose one open finding needed the
person's decision asked them, and the person answered to bring the question
back on Monday. The Fixer set a listener for Monday and rested; Tend reminded
it the fixes were still owed, and resting again marked it Stalled, though the
person chose the wait.

**What**:

- "Until a time" is one condition any Tendy may rest on, for every role and
  toolkit, but only for a time the person gave, such as an ask they answered
  with a date. A Tendy cannot put off its own debt.
- Meanwhile the Tendy shows as waiting until then, gets no reminder, and no
  stall goes to the Tendy that started it. At that time the usual rules hold
  again.

**How to verify**:

- A Fixer owing fixes, whose ask the person answered with a later date,
  rests: no reminder and no stall until that time, then the usual reminder.
- A Tendy that names a time the person did not give still owes its work.
