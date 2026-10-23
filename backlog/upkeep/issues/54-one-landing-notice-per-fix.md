# UPK-54 — One landing notice per fix: a keeper who also reported the trouble hears it once, and each mail arrives once

ID: UPK-54
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-113 (report 36): the keeper filed R-110, R-111 and R-112. When each fix
landed, it got two notices: "Upkeep fixed what you reported…" and
"R-N landed in tend …". The landed mail with message number 99 (R-111), and
then 101 (R-112), was also delivered twice.

- `reportersOf` left out the watcher's session but not the keeper's, so
  `tellReporters` sent `fixedWords` (and `closedWords` on a close) to the
  keeper, on top of `landedKeeperWords` from `tellKeeper`. `upkeep.json`
  lists the keeper in `told` for R-110, R-111 and R-112.
- The repeated message did not come from the station. Each of those cases
  has one builder and one landed outcome, and a second `landed` call threw.
  The daemon log shows `mail held for "sess-ec5199eb-7fca" was not spoken; it
  goes again: The mail was not spoken because the turn ended before the
  program read it.` at 15:21:09Z, about six minutes after R-112's commit
  7072f8d (15:15:24Z). That message comes from `consumedAtSettle` in
  `apps/daemon/src/conversations/conversation-host.ts`. It dropped a steer
  that Claude Code had already read, and `mail-delivery.ts` sent it again.
  That is a daemon bug and is split out as its own report.

## What

- `reportersOf` also leaves out `standing.keeper`, so the keeper hears only
  its own words for a landing (`landedKeeperWords`) or a close.
- `landed` is idempotent per case and commit. A repeated call for a case
  that already landed with the same commit returns the same answer and sends
  nothing. Another commit is still refused.
- The keeper's landing notice carries the requestId
  `upkeep-landed-<case>-<commit>`. Every other station mail still gets a new
  requestId, and the parameter is now required.
- Tests in `tend.station.test.ts`:
  - a keeper-filed report lands, and the keeper hears only the landed words;
  - a keeper-filed report closed as not Tend sends no closed mail to the keeper;
  - a repeated `landed` sends nothing, and a different commit is refused;
  - the existing test still checks that other reporters get `fixedWords`.

## Comments

- Fix commit: see `fix(upkeep): one landing notice per fix` on tend main.
- The daemon's double delivery of a steer that was already read goes to the keeper as its own report.
