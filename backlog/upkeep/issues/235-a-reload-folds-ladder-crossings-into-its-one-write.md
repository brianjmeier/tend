# UPK-235 — A reload computes ladder crossings in its one atomic write

ID: UPK-235
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-342. Since UPK-233 (R-338) every install gate failed, so alpha.190 (R-338, R-340) and R-335 could not publish. `daemon-server.test.ts` › "a retained reload commits its exact receipt with the activated pair across replacement and pruning" failed every run (`postCommitStoreAttempts` 0 expected, 1 received). Station hosting's `publishLadderCrossings` called `writer.writeIfChanged` after every reconcile commit. A retained reload has already committed its receipt atomically, so that call was a second store attempt, and in production an extra write could race the reload's receipt.

## What

- `publishWorld` (`stations/station-hosting.ts`) applies `withLadderCrossings` inside the same document transform that activation and reload commit. It uses the fence of the world being committed: the incoming version's config for each prepared action, today's activation otherwise, and none for a station leaving the host. A reload therefore makes exactly one store attempt. Boot after migrations still surfaces a crossing, because that reconcile now counts a crossing change as a change.
- The standalone post-commit `publishLadderCrossings` is gone. `agents.configure` already folds crossings into its own write, and no other trigger lacks a write of its own.

Tests: the atomic-reload test passes unchanged. A new `station-hosting.test.ts` case covers a reload that newly fences a station and one that keeps its crossing: each makes one store attempt and leaves the crossing frame on the station. UPK-233's tests still pass.

Size: install.

## Comments

- Fixed in the commit whose trailer reads `R-342 · UPK-235`.
