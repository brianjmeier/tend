ID: TURN-5
Status: done
Landed: 47a28d0262
Type: bug
Created: 2026-12-24
Project: turns
Reports: ede76301a7eed98fe2589d90f81215568cd6a89e4ae3405c94336887c4877f29

# A running background command counts as work

**Why**: A command a Tendy ran in the background ended, and Claude Code
began a turn by itself to read that. Between the two, Tend took the Tendy
for idle. The reminder reached it while its next background command was
running.

**What**:

- Background work counts as over only once Claude Code says its session is
  idle. A version that does not say so is read as before.

**How to verify**:

- One command ends, the turn it starts runs another: no reminder.
- A turn that ends with nothing running and no result is still reminded.
