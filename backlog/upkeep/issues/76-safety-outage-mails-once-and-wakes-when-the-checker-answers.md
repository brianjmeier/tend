# UPK-76 — A Safety outage mails the PRs lead once, and the lane wakes when the checker answers

ID: UPK-76
Status: done
Type: bug
Created: 2026-10-25
Project: upkeep

## Why

Report R-136 (the Upkeep keeper). From Fri 21:44Z to Sun 09:09Z the PRs station mailed its lead a "Safety wall passed" notice about every hour for #3986, roughly 24 times, while Safety stayed down. Each retry failed and started a new wall.

`settleChecked` in `examples/stations/brian/stations/prs/store.ts` mailed the lead through `wallToLead` on every park, keyed on the wall's end time, and `checker-back` was met only by the one-hour timer. The restart brief told the fixer "the Safety checker's wall has passed", which was not true.

## What

- The wall mail is keyed on the assignment, so a retry that meets the same outage parks again without a new mail. It reads "waiting for the Safety checker; it retries when it answers".
- `checker-back` is met as soon as the Safety checker's newest own verdict in `permissions.checks` judged a call (`isCheckerAnswered` in `lib/lanes/parking.ts`); the hour stays as a slow fallback probe.
- The restart brief says "the Safety checker may be answering again".
- Known limit: a second, separate outage on the same assignment is not mailed again.

Tests in `stations/prs/ticks.test.ts`: three walls with the checker down mail the lead once; the checker answering wakes the lane before the wall ends; a failed fallback probe sends no mail; an ordinary failure after the checker is back still gives up as before. `lib/lanes/parking.test.ts` covers the health signal.

## Comments

- Landed in the commit `fix(prs): a Safety outage mails the lead once and wakes the lane when the checker answers`.
