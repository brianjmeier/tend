# UPK-374 — A Fixers worker with nothing to change still closes its lane with a report, and Fixers doesn't brief a lane that owes nothing

ID: UPK-374
Status: done
Type: bug
Created: 2026-11-06
Project: upkeep

## Why

R-510 (report 227). On 2026-11-06, Fixers briefed workers on #4352 (fix, twice), #4355 (fix), #4298 (followups) and #4298 (verdict, same session). Each turn ended with no report and nothing changed. The lane recorded "its turn ended with nothing changed", and the row showed "gave up".

What started each lane, read from the devbox's `~/.local/state/tend/fixers/prs.json` engine assignments:

- #4352 fix, assignment 5041: `conflict:84ac4abe…`, a real conflict with base at head 635681a. The worker was the adopted Workers session that built the PR (`adopted: true`).
- #4355 fix, assignment 4976: `ci:b9e4d2c8…`, failing CI at that head. This was also an adopted Workers session.
- #4298 followups, assignment 5046: `approval:PRR_…:kcharvi`, an outside approval to read for follow-ups.
- #4298 verdict, assignment 5067: `drop:RFMQE_…`, a merge-queue ejection.

So no start rule held on a stale reason. Each lane owed real work by its own rule, and an approval does not cancel a conflict, failing CI, an approval to read, or an ejection. The fault was in how a lane closes. The verdict and followups briefs offered no `nothing` close, so a worker that judged nothing owed simply stopped. And the store counted a quiet turn as a failure right away, then re-sent the whole brief.

## What

- The verdict and followups briefs (`lib/pr-station/briefs.ts`) now name the `nothing` close: kind `nothing` with a one-line `reason`. The fix and second-pass briefs already had it. `settle` in `lib/pr-station/lanes.ts` already treats `nothing` as handled at the head, from any lane.
- `lib/lanes/store.ts`: a worker whose turn ends by itself, with nothing moved and no report, first gets one reminder in the same session, sent once per assignment at that head. The reminder words come from the station's required `reminder` (Fixers: `reminderOf` in `lanes.ts`; Backlog: `reminderOf` in `stations/backlog/report.ts`, naming the lane's own report kinds). Only the next quiet turn counts, with the reason "its turn ended with nothing changed after a reminder". That strike gives up at once (`REMINDED_STRIKES = 1`), so the worker still hears from the station at most twice: the brief, then the reminder.
- No reminder goes out when the station already has its own word for the worker: a refused report, a report it dropped or noted as failed, or a held continuation (Push). A crashed or vanished session still gets its second brief, as before.

Tests:

- `lib/pr-station/ticks.test.ts` (start rule): an approved PR with no fix-now findings, where only a bot left review comments at the head, starts no fix lane; only the followups read starts. This passes before the fix too: the station state shows no start rule held without real work, so no rule changed.
- `lib/pr-station/ticks.test.ts` (Fixers store): a verdict worker and a followups worker that file `nothing` close the lane as handled at the head, with no failure and no second worker. Both briefs name the `nothing` close. These failed before the fix.
- `lib/lanes/store.test.ts`: a turn ending without a report gets one reminder in the same session before it is counted; the quiet end after that reminder takes the strike.

Open: in the devbox state, the #4352 and #4355 fix workers were adopted Workers sessions. Their Claude transcripts in the Workers workspaces have no entries after the brief was sent, so whether those briefs reached a live agent could not be confirmed.

## Comments

- Landed in the commit that carries this ticket (`R-510 · UPK-374` trailer).
