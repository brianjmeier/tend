ID: BOARD-3
Status: done
Landed: 87284bbef
Type: bug
Created: 2026-12-23
Project: boards

# A double click on Keep keeps the lease

**Why**: Keep on a lease in Resources turns into Stop keeping as soon as the row is
read again. If that happens between the two clicks of a double click, the
second one undoes the first, and the lease ends up not kept.

**What**: A double click counts as one press.

**How to verify**: with a row that is read again between the two clicks, double click Keep:
the lease is kept, and one press was sent.
