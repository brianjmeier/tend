# UPK-502 — What a Tendy runs on crosses the link

ID: UPK-502
Status: needs-triage
Status was: todo
Type: task
Created: 2026-11-28
Project: upkeep
Blocked by: nothing

## Why

A toolkit reads which program, model and effort a Tendy runs on only
for Tendies on its own machine (UPK-498). A Tendy hosted on the linked
machine reads as nothing, so a toolkit on the devbox cannot name what a
Mac Tendy runs on. It cannot simply be added to the listing line: a
daemon on main reads each line as an exact record, so it refuses the
whole listing from a daemon that adds a field, says "devbox listed its
Tendies in a shape this daemon does not read" and reads again every
5 s. The two machines are updated minutes apart, and one reached with
`otherBuild: "logged"` stays behind for longer.

## What

Listing lines that a daemon on an older build can still read, then
`runsOn` on them. Two ways were found; which one is the owner's
question:

- The decoder for listing lines drops keys it does not know, landed one
  install ahead of any new field, so the install after it can add
  `runsOn`.
- The field rides in a place a daemon on main already ignores. The
  review found no such place today.

## How it is proved

A listing line written by the new build decodes on the build before
it, and a toolkit's tool on the devbox reads a Builder on the Mac with
its program and model.

## Ref

`apps/daemon/src/machines/listings.ts` (`farTendyLine`, `farLine`,
`LISTED_SINCE`); `packages/protocol/src/decode.ts` (`struct`,
`expectExactRecord`); the test "a line this daemon sends … is read by a
daemon on main" in `apps/daemon/src/machines/listings.test.ts`.

## Comments
