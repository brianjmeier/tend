# UPK-37 — A station header names stuck requests in plain words, and says nothing when none are stuck

ID: UPK-37
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

R-88, from report 22: every station header read "8 requests waiting · 9
outgoing requests". That counted every open request, fresh or not, so it
named Tend's request plumbing instead of anything Brian could act on: not what
waits on whom, and not whether anything was wrong.

## What

The header words were built in the renderer
(`packages/renderer/src/shell/request-rows.ts` `requestCountWords`, drawn by
`StationPage.tsx`), not in `packages/tend/src/request-rules.ts` as the spec
guessed; the fix lives where the words were.

- `request-rows.ts`: `requestCountWords` is gone. A pending request is stuck
  once it has waited `STUCK_AFTER` (5 minutes; requests carry no deadline) by
  the page's clock. `stuckRequestWords` groups stuck requests by the other
  party and kind: "2 waiting on Pantry for a database", "1 Backlog delegate
  request waiting for you", and "1 ship request you sent, still waiting" for
  a request the person opened.
- `StationPage.tsx`: while the daemon's counts say anything stands, the page
  reads the station's requests (again whenever they move) and shows the line
  only when some are stuck; phone and desktop say the same words. Pressing it
  lists just the stuck requests with their age; a refused one leaves the list,
  and the list closes when nothing is stuck.

## Comments

- Fixed in the commit that adds this ticket. Size: install (renderer only; no
  station code changed).
