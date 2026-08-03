# 10 — Move and arrival

Status: ready-for-agent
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
