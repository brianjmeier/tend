# UPK-459 — A Fixers or Reviewers session in a shared checkout gets a database of its own

ID: UPK-459
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-634. On 13 Nov, Fixers second-pass workers merry-orca (#4455) and fair-ocelot (#4454) asked `actions.workers.database` for a fresh database and were refused with "Only a Worker standing in a checkout here is stood in one of its own." They fell back to the checkout's existing database, so the fresh-migration proof had to wait for CI's db lanes. Workers' `holderOf` finds a session in any of three rosters (Workers, Fixers, Reviewers), but when the checkout was shared and could not share its database, `ownCheckout` was wired with the Workers roster and Workers' clones only, so a Fixers or Reviewers session was never found there.

## What

- The station a session stands in moves it. `createProfileWorkers` gives every worker station `ownCheckout(tend, sessionId)`, built on its own roster, clone namespace and `cloneFor`. Fixers and Reviewers offer it to their own sessions as `actions.<station>.ownClone` (access `station`).
- Workers' database passes the holder (with the station it was found in) to `ownCheckout`. A Workers holder is moved as before. A Fixers or Reviewers holder is moved by invoking that station's `ownClone` as the session, and the lease is served at the clone that station's roster now names.
- Deviation from the spec: the spec had Workers write the Fixers or Reviewers roster and prepare clones in their namespace itself. Instead, the owning station does both. A roster file serializes writes only inside the station that holds it, so a write from Workers could race with Fixers' own and lose an entry. A second workspace binding on the same clone root could also claim a spare the owner claims.
- The three rosters are named once (`standingRosters` in `workers/station.ts`), and holder lookup and finished holders both read that list.
- When the station's roster does not hold the session, the refusal names both: "Session <id> stands in no checkout on the <station> roster, so it cannot be moved into a clone of its own."
- Tests: in `workers/tend.station.test.ts`, a Fixers session and a Reviewers session in a shared checkout ask for a database. Each is moved by its own station's `ownClone`, its roster names the new clone, and the lease is served there. In `pr-station/own-clone.test.ts`, the Fixers and Reviewers move lands in that station's roster and clone namespace, and both stations offer `ownClone`. The existing Workers own-clone test and the "Only a Worker standing in a checkout here asks for a database." refusal still pass.

## Comments

- Landed in the commit that carries `Upkeep: R-634 · UPK-459`.
