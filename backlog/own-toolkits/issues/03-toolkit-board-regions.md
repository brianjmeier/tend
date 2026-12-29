ID: OWN-3
Status: backlog
Landed:
Type: feature
Created: 2026-12-29
Project: own-toolkits

# Let a toolkit supply its own board region

The board toolkit binds `safety-rules.refused` itself. A board saved before
that binding has no Safety region. When toolkits can declare board regions,
let Safety supply its region to gardens that hold its rows.

Verify that a saved board and a new board both show refusals, that removing
the provider leaves an explanation where it is needed, and that the board
can load without Safety.
