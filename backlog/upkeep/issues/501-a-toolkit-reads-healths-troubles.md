# UPK-501 — A toolkit's code reads Health's troubles on its machine

ID: UPK-501
Status: in-review
Type: feature
Created: 2026-11-28
Project: upkeep
Blocked by: nothing

## Why

A watcher that files what goes wrong without a Tendy noticing needs the
troubles Health shows. `daemon.report` opens only to the app
(`set-up-map.md` §2 and §5, gap 4). Reading log files through `World`
works but ties a toolkit to where Tend keeps its logs.

## What

A read of the same groups Health shows (kind, reason, subject, words,
count, first and last seen) for a toolkit's code, on the machine it
runs on.

## How it is proved

A trouble Health groups shows to a toolkit's tool with the same words
and count, and a second one of the same kind raises the count.

## Ref

`backlog/upkeep/set-up-map.md` §5.4; `packages/protocol/src/health.ts`;
`apps/daemon/src/compose.ts` (`daemon.report`).

## Comments
2026-11-28: Brian: "Also a Health watcher now" (U4, FD-R114). This is the first Upkeep ticket to build.
- 2026-11-28: built. Added `tend.troubles()` returning `{ kind: "troubles", groups }` with the same `ReportedGroup` entries Health shows on that machine (`diagnostics.groups()` plus `outageGroups`), or `{ kind: "refused", why }` when called outside a toolkit's own code (`toolkit === null`). Proved against `daemon.report` on `devbox` and `local` in `compose.test.ts` and in `tend.test.ts` / `runtime/index.test.ts`.
- 2026-11-29: on main at `39e5763a43` after an isolated review, a fix round and a green whole suite (0 failures). In no install yet; what the review left is UPK-505.
