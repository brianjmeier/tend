ID: PULL-15
Status: done
Landed: d35f45571b
Type: bug
Created: 2026-12-26
Project: pull-requests
Reports: 6c0d155a42296bdd999598e929b0651f0e177a08702301fe8d681a357dbe9a73

# Show review approval without promising a merge

**Why**: The garden’s Reviewer can approve a change while it is still a
draft or needs a decision. That approval says nothing about when it lands.

**What**: When the graph has no current hold to show for an approved head,
show the Reviewer’s verdict. Keep the draft label, known holds, queue and
landed states. Change no ready or merge decision.

**How to verify**: Read the graph after approval and before the next look,
including on a new head held in draft. It shows the verdict, not a promise
to merge. Once a hold is known, the graph names it. A queued change still
reads in the merge queue, and a merged change reads landed.
