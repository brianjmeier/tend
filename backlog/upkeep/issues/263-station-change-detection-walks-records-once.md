# UPK-263 — Station change detection walks both records once instead of round-tripping them through JSON

ID: UPK-263
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-374 (report 220). A 5.5-minute CPU profile of the devbox daemon (alpha.197) showed JSON.stringify at 35.3% and JSON.parse at 16.6% of self time, and about 57% of all time under the state commit in `sameVisibleStation`. `serializedVisibleStation` (`packages/protocol/src/board-snapshot.ts`) stringified the station, parsed it back, sorted every key at every depth with `canonicalJsonValue`, and stringified again, on both sides. `state-writer.ts` ran it on every commit for every republished station, and `snapshot-merge.ts` used the same comparison. Station records carry their whole draw, so the PRs, Backlog, Workers and Safety draws made each commit expensive and everything else waited behind it.

## What

- `sameVisibleStation` stays in `board-snapshot.ts` and now walks both records once: no allocation, exits at the first difference, skips the top-level `updatedRevision`, ignores key order. It gives the JSON round-trip's answer: undefined, function and symbol values count as absent keys and as null array elements; NaN and Infinity equal null; `toJSON` values (Dates) compare by what `toJSON` returns; boxed primitives unwrap; only own enumerable keys count.
- `canonicalJsonValue` and `serializedVisibleStation` are deleted. No fingerprint or cache is added.

Tests: `packages/protocol/src/same-visible-station.test.ts` keeps the old round-trip as the oracle and checks agreement on 9,000 generated pairs (equal with keys reordered and `updatedRevision` changed, one leaf changed deep in the draw, one top-level field changed) and on the JSON edge cases. It also checks that two equal 5,000-row draws compare in under 5 ms without calling JSON.stringify or JSON.parse. `apps/daemon/src/state/state-writer.test.ts` stays green, and so do the core, stations and machines shards.

Size: install. Re-profile the devbox with the same `--cpu-prof` run after the install.

## Comments

- Landed in the commit that adds this ticket.
