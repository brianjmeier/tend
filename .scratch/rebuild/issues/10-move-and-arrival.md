# 10 — Move and arrival

Status: resolved
Blocked by: 08
Plan: §5 (move rules), §6 (arrivals), §7 (order), §2 (Arrival)

Ownership transfer between like homes, and the closure that greets it.

## What must be true

- `move` changes ownership only; legal only when source and destination
  declare the same machine and terminal — anything else a labeled
  error.
- Move clears the card's context slot; the agent slot rides along; the
  moved session appends to its new context's order.
- `move` belongs to the session's current owner — and to the user.
- Only a move triggers `arrival` (spawn does not); it runs after the
  move commits; `run(tend, session, ctx)` with `{id, displayName,
  alive}`; failure lands on the frame (`arrival-failing`).
- An agent's tool surface follows its new owner (asserted fully in 14).

## Answer

Move lives in the session host, arrival in hosting, joined by a
`HostingPort` the daemon entry wires. 9 new tests (5 move, the arrival
e2e pair, the procedure arm, ownership walls).

- Legality compares the SESSION's recorded facts to the DESTINATION's
  declaration — one rule that also covers a session whose own context
  left the canvas (§11's "move rules apply").
- The move commits in one write: removed from every context, appended
  to the destination, context slot cleared, agent slot riding. The
  promise resolves on that accept.
- The arrival fires after the commit, with the destination's own
  handle and fresh props; failure narrates `arrival-failing` (clamped)
  on the destination and never reaches the mover. The narration is
  orphan-proofed like loop-failing: it ends with the arrival that
  raised it (reload to an arrival-less config strips it).
- `sessions.move` {id, contextId} joins the user's procedures.
- Scope: move belongs to the current owner — and to the user; a moved
  session's next move belongs to its NEW owner (tested).
- Veto semantics stay unbuilt per §6: "settled when first needed."

Gates: 324 bun / 0 fail · tsc clean · both builds · cargo untouched.
