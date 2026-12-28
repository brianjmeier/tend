ID: TURN-6
Status: done
Landed: b2c6dc17e9
Type: bug
Created: 2026-12-24
Project: turns
Reports: 20c409d831c4dc55d729e32e89e85deb9242eefcb6da34a34ac5707964309e43

# An end that was accepted is carried through, whatever happens to the call

**Why**: On a slow machine, ending a Tendy that has a worktree ran past the
call's 60 seconds and was cancelled. The Tendy stayed listed as idle, was
never archived, and its worktree stayed, however often it was asked.

**What**:

- Once an end is accepted, Tend finishes it, also after the call that asked
  has run out and after a restart.
- The caller hears that the Tendy ended or is still ending. A step that
  fails says why, and the Tendy can be ended again.

**How to verify**:

- The call runs out while a step is held: the end still completes, and
  nothing kept is lost.
