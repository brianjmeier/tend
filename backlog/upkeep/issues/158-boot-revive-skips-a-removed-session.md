# UPK-158 — Boot revive skips a session that was removed before its turn, and does not log it as an error

ID: UPK-158
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-244 (report 134). On the devbox, boot revive logged `boot revive of "sess-6c18fbc3-52ca" failed: The session "sess-6c18fbc3-52ca" does not exist.` at error level. The log watcher counted 8 of these between 23 Oct and 27 Oct. Boot revive reads its list once from the document at boot. `reviveRestedByDaemon` in `apps/daemon/src/bootstrap/boot-revive.ts` then takes ids off that list, a gap apart, and never checks that an id still stands. A session that was archived, pruned or moved off this machine before its turn makes revive throw "does not exist", and that throw was reported as a failure.

## What

- `reviveRestedByDaemon` takes a required `stands(id)` and checks it right before each revive. A session that no longer stands is skipped: not attempted, not failed, not reported. `standsIn(current, machineId)` gives that check from the current document: the session must still be on this machine with its interruptedTurn. `daemon-sidecar.ts` binds it to `writer.current()` beside `revive`.
- If the session is removed after the check and revive throws `The session "<id>" does not exist.`, the sweep logs one info line, `boot revive: <id> was removed before it could revive`, and does not count it as failed. Every other revive failure is still reported as an error.
- Tests in `boot-revive.test.ts` use a fake clock: a session removed before its turn is skipped; the race after the check gives one info line; `standsIn` follows the current document. The existing test "a failure is one line and the sweep goes on" still covers other errors.
- Separately, `tooling/station-vocabulary.test.ts` now lists the PRs ladder (`prs/ladder(.test)?.ts`, from UPK-157) among the files that write an ask's `context` field. That gate was red on main without this fix.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
