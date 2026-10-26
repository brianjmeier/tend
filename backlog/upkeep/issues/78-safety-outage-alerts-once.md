# UPK-78 — When Safety keeps answering "unavailable", one alert reaches Brian and the keeper within minutes

ID: UPK-78
Status: done
Type: bug
Created: 2026-10-25
Project: upkeep

## Why

Report R-135 (Upkeep keeper, report 52). From Fri 2026-10-23 19:23Z to Sun 2026-10-25 22:49Z, Safety on the devbox answered "unavailable" for every check it could not review: the R-102 price cap refused unpriced models (fixed in R-128). Nobody was told. Agents saw PERMISSION_CHECKER_UNAVAILABLE one call at a time, and the PRs station mailed its lead hourly. Brian and the keeper found out on Sunday evening, and the weekend's work on the devbox stopped.

Cause: `safety/reviewer.ts`, `review`'s rejection branch. When the reviewer could not be asked, it wrote one `options.report` line per check (a console warning) and refused the check. Nothing counted consecutive failures, and nothing raised one alert for the person.

## What

- `safety/outage.ts`: an outage opens at the first check refused because the reviewer could not be asked, and closes at the next verdict a reviewer gives. It is told the time through the station's injected clock.
- At 15 minutes (`SafetySettings.outageAlertMs`) with at least 2 failed checks, it raises one alert: one `sessions.send` with `to: "user"` to the session whose check failed last ("Safety cannot review checks: <cause> Since <start>, <n> checks were answered unavailable."), and one `reports.file` with stable evidence (`station safety`, `Safety cannot review checks`), so repeats fold into it and reach the keeper.
- Nothing more is sent during that outage. The next verdict sends one "Safety is reviewing again after N minutes." mail and closes it; an outage that never alerted closes silently.
- The threshold is checked when a check fails, on every reconcile (the 30-second loop, each check, each gated pass) and after each verdict action.
- The per-check "could not be asked" report line is gone; the outage replaces it.

## Comments

- Tests (`reviewer.test.ts`, "an outage"): 16 minutes of failing checks send exactly one mail and one report (fails before the fix); 3 hours still only those two; a verdict sends one recovery mail and the next outage alerts again; failures that clear within 15 minutes send nothing; one failed check, a long quiet, then success sends nothing.
- Landed in the commit that adds this ticket.
