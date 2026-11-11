# UPK-417 — Freeing an idle Worker's checkout never archives the Worker

ID: UPK-417
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-563 (report 307). Workers Brian started vanished from the Workers page a day after their conversation ended. A Worker whose conversation had exited for `ENDED_GRACE_MS` (24 h) with an unretained clone was disposed with how `release`. `reclaimOrRetain` ended in `settle` (`lib/clone-disposal.ts`), which wrote `archived: true` whatever the reason, so freeing disk archived the Worker. 11 user-started Workers on the devbox were archived this way between 4 and 11 Nov, tawny-puma among them. Its `endedAt` also stayed at its first end although its conversation restarted and ran on, because `noteEnded` only compared "exited" against "not exited" and never noticed a new conversation.

## What

- `settle` takes how the disposal ends: `archive` (an archive or delete intent, a departed Worker, a stale archived clone, a recheck) sets `archived: true`. `free`, used only by the idle rule, leaves the Worker live and records `cloneReleasedAt`, or `cloneRetention` when the clone holds work outside a PR.
- A freed Worker is not idle again. Archiving it later queues no clone work. A departed freed Worker still archives. When its session wakes, the existing restore path prepares a fresh clone at its recorded path and clears the release record.
- `endedAt` comes with `endedEpoch`, the conversation epoch that ended. If the session's current conversation is not exited, or exited under another epoch, `endedAt` clears on the next pass, so a restarted conversation starts the day over from its new end.
- Session retirement treats a freed clone as gone, so it does not read unsaved work from a folder that no longer exists.
- The Workers page keeps a freed Worker and shows a `checkout freed` chip on its row.
- Unchanged: the 24 h grace, retention of clones with unpushed work, and the 11 Workers already archived; the keeper lists those for Brian.

## Comments

- Landed in the commit that carries this ticket (`fix(workers): freeing an idle Worker's checkout never archives it`).
