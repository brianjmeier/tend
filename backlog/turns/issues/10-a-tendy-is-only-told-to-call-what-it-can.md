ID: TURN-10
Status: backlog
Landed:
Type: bug
Created: 2026-12-28
Project: turns

# A Tendy is only told to call what it can call

**Why**: A Reviewer started by hand has no assigned review. It was told to hand in with a tool that then refused it, reminded of the same tool, and shown as stalled though its work was done. A letter also asked a Reviewer to answer with a tool its role does not have.

**What**:

- What a reminder or a letter names is taken from what that Tendy can call then.
- A Reviewer without an assigned review leaves its result as any Tendy does.
- A letter to a Tendy that cannot answer by mail says how its answer gets back, or asks for none.

**How to verify**:

- Start a Reviewer by hand, let it finish: its result is kept, no reminder comes, and it does not read as stalled.
- A Reviewer with an assigned review hands in as today.
- Send a letter to each shipped role: none names a tool that role lacks.
- The fixes' commits end with `Fixes-report: d7a7a97e9e8f` and `Fixes-report: a7c1bc8e1557`.
