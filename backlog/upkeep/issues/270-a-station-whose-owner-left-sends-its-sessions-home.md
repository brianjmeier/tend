# UPK-270 — A station whose owner left sends its sessions home, and its former owner or Brian can clear it

ID: UPK-270
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-386 (report 225). On dev-brian the workflow stations wf-707a65c7-rewrite and wf-707a65c7-review stood for good after their workflow ended. Four finished sessions sat in them (bold-ibex, autumn-marten, keen-koala, kind-whale; THE-5373). When an owner leaves, `station-hosting.ts` retires the stations it owned. A station that still had sessions stayed as an ownerless `station-unavailable` shell, and `tend.stations.release` was a quiet no-op for it. No station saw its sessions in `ctx.sessions`, and `requireMoveAuthority` left moving them to Brian alone, by hand.

## What

- A shell remembers the station whose session owned it (`formerOwner { stationId }` on the station record) and wears the new frame `owner-gone` ("Owner gone"). Its detail names the sessions still running in it.
- Whenever a shell holds a session that is not alive, the daemon sends that session home through the person's move, keeping its record. Home is the last running station it was moved from, else the station that owns its lifecycle, else the former owner station. Once the shell is empty, it goes. A running session keeps the shell until it rests. Tend has no default workspace, so a session with no running home waits in the shell and the frame says so.
- The shell's recovery press is "Send them home" (`host.sendHome`, the person's only). It sends every session home, running or not, and clears the shell. A session with no running home is named in the refusal.
- The former owner station sees the shell's sessions in `ctx.sessions` (`hostedIn` the shell), may move them, and `stations.release` from it clears the shell. A release on a shell is never quiet. It is refused with its reason when another station asks, when the shell is a root station's, or when an older build left it unnamed.
- The state rung "shells go home" marks every ownerless shell an older build left (`formerOwner { stationId: null }`). The first start of this build sends their resting sessions home (wf-707a65c7-* on dev-brian).
- `host.sendHome` joins the generated Rust wire.

Tests: `station-hosting.test.ts` (session-owned stations: resting sessions go home and leave no shell; a running session keeps the shell until it rests; the Send them home press; the former owner may move and release, a stranger is refused with the reason; an older build's shell is cleared at start; release paths), `state-document-version.test.ts` (the shells-go-home rung), `StationPage.test.tsx` (the owner-gone frame offers Send them home).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
- The one-time rung also marks a root station's shell, if one stands when this build first starts. Its resting sessions go home too. That move is non-destructive (records kept).
