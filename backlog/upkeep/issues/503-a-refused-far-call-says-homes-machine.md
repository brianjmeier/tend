# UPK-503 — A refused far call says Home's machine, not `local` or `tools.run`

ID: UPK-503
Status: in-review
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing

## Why

When a toolkit's tool on the devbox runs one of its own tools on the
Mac and the link is down, it is refused with "the link to local is
down, so tools.run got no answer". That names the internal machine id
`local` and the call name `tools.run`. The app calls that machine
"Home's machine" (`machineWordsOf`), and a person never sees
`tools.run`.

## What

`machineFaultWords` words the refusal with the machine as the app
names it, through `machineWordsOf`, and without the call's internal
name. The same words reach every refusal it makes: signed out,
unreachable, refused and no answer in time.

## How it is proved

The two-machine test "with Home's daemon gone, tend.onMachine on local
from devbox is refused …" in `apps/daemon/src/compose.test.ts` reads
the new words; it pins today's words until this ticket changes them.

## Ref

`packages/protocol/src/answer.ts` (`machineFaultWords`, around line
74); `packages/protocol/src/machines.ts` (`machineWordsOf`,
`HOME_MACHINE_WORDS`); `apps/daemon/src/machines/forwarded.ts`,
`start.ts`, `stop.ts`.

## Comments
- 2026-11-28: fixed. `machineFaultWords` now takes `homeOn` and formats the machine with `machineWordsOf(homeOn, id)` while omitting the internal procedure name across all four fault reasons (`signedOut`, `unreachable`, `refused`, `deadline`). `forwarded.ts` passes `homeOn` computed in `route.ts`, and `start.ts`/`stop.ts` pass `null` (they only target linked machines). Proved by `answer.test.ts` and the two-machine `tend.onMachine` test in `compose.test.ts`.
- 2026-11-29: on main at `39e5763a43` after an isolated review, a fix round and a green whole suite (0 failures). In no install yet; what the review left is UPK-505.
