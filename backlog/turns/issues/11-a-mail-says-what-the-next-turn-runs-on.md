ID: TURN-11
Status: backlog
Landed:
Type: bug
Created: 2026-12-28
Project: turns

# A mail says truly what the next turn will run on

**Why**: The answer to a mail said its reader waits for a sign-in. The reader began a turn at once on its next account. The words came from how its last turn had ended.

**What**:

- The answer uses the rule the turn itself uses to choose an account.
- It names a sign-in only when no account in the list is ready.

**How to verify**:

- The first account is signed out and the second is ready: the answer says nothing of a sign-in, and a turn begins.
- No account is ready: the answer names the sign-in that is needed.
- The fix's commit ends with `Fixes-report: 16890317f497`.
