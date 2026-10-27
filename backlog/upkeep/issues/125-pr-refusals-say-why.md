# UPK-125 — PRs actions on a merged or untracked PR say so, instead of "Only your pull requests…"

ID: UPK-125
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-185 (report 98). The PRs lead pressed rebase on #4033 and #3981, both Brian's and both merged, and heard "Only your pull requests are rebased here." That read as an ownership problem. `rewritable`, `close` and `setDraft` in `examples/stations/brian/stations/prs/store.ts` folded three cases into one ownership message: the PR is not tracked, it is merged, or it is someone else's.

## What

One helper, `ownOpen`, checks the cases in order and names each:

- not tracked: "#N isn't an open PR this station tracks; it may be merged or closed."
- merged: "#N is already merged; there's nothing to <verb>."
- not Brian's: the ownership line as before.

Rebase, squash, close and draft/ready all go through it. The station keeps no closed fact: a closed PR leaves the open list, so it gets the not-tracked line, which names closing.

The herald flagging merged PRs as behind main is a separate problem, not covered here.

## Comments

- Fixed in the commit that adds this ticket. Test: `presses.test.ts` "a refusal names why: merged, untracked, or someone else's".
