ID: TURN-9
Status: backlog
Landed:
Type: bug
Created: 2026-12-28
Project: turns

# A call that is cut off after its work says what it did

**Why**: On a busy machine a mail was delivered, but the call that sent it ended with "timed out". The Tendy that sent it could not know, and sending again makes two.

**What**:

- When a call runs out of time after its effect is kept, the answer says what was done. For a mail that is at least "delivered".
- When nothing was kept, the answer says that, so trying again is safe.
- When it cannot be known, the answer says so and names what to read first.

**How to verify**:

- Hold a mail's answer back after it is stored: the call says it was delivered, and one mail is there.
- Hold it before it is stored: the call says nothing was sent.
- The fix's commit ends with `Fixes-report: 5e348b091f59`.
