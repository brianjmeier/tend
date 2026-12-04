ID: ASK-05
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: asks-and-messages
Spec: [Asks and messages](../spec.md)

# An answer does not wake a Tendy that works on an assumption

**Why**: From FD-R294. Twelve of his answers were one word ("agreed", "freeze"), and each cost the session a whole turn. In Tend each answer goes to its asker as one mail, and mail wakes it, also when the ask waits on an assumption and the Tendy is already working.

**What**: An answer to an ask that waits on an assumption arrives with the Tendy's next turn. Whether two answers in a row already join into one turn is to be checked first.

**How**: Belongs with the spend tickets: turns woken by mail are most of the spend.
