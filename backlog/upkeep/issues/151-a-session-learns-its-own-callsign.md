# UPK-151 — A session can learn its own callsign, so it knows when the board names it

ID: UPK-151
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-240 (report 107). A PR card said "its lease is with golden-stork · 19h", and the session golden-stork could not confirm the name was its own. `actions.prs.inspect({self:true})` carries no callsign, `sessions.peers` leaves the caller out, and `callerWordsFor` (`apps/daemon/src/transport/procedures.ts`) named the caller's callsign only on `sessions.send`'s description. The session had moved from Claude Code to Pi, which lists tools differently, and had to guess.

## What

- Every Tend tool a session lists ends with "You are session <callsign> (<sessionId>)."; `sessions.send` keeps its mail-back clause.
- `sessions.peers` answers `you: {sessionId, callsign}` beside `sessions`; the list still leaves the caller out.
- Station inspect actions are unchanged: the daemon owns identity.

Tests: `apps/daemon/src/transport/session-peers.test.ts` ("a session asking for its peers is told itself apart from them…") and `apps/daemon/src/transport/procedures.test.ts` ("a session is reached by its callsign as by its id…").

Size: install.

## Comments

- Landed in the commit "fix(sessions): a session learns its own callsign from its tools and sessions.peers".
