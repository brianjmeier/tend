# UPK-435 — Safety's page and sidebar row show its real reviewers and whether checks are getting verdicts

ID: UPK-435
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-607 (report 317). On dev-brian the Safety header read "dev-brian · 0 sessions · 0 live" and its sidebar row "Safety dev-brian 0", while `tend sessions --station safety` listed 20 reviewers, 17 alive. During the outages of 11 Nov 20:30 and 12 Nov 00:13–00:19, Brian could not tell from Safety's page whether Safety worked.

Cause: Safety spawns every reviewer `unlisted: true` (`safety/reviewer.ts`), and the station header (`StationPage.tsx` `subtitleOf`) and sidebar count (`Shell.tsx` passed `listedStations(...)` to `sidebarSections`) both dropped unlisted sessions before counting. `tend sessions --station` counts them.

## What

- The station header counts every session the station holds, unlisted ones included (sessions, inside, live). The sidebar section count adds the station's unlisted sessions to its rows; unlisted sessions still stay off the rows and the palette, and still do not count as needing you. The count's words are "N items", not "N listed items". `sessions.show` no longer says unlisted sessions are off the counts.
- Safety's page shows a health line under any alert: the time of the last verdict a reviewer delivered (rule matches do not count), the verdicts delivered and the checks answered unavailable in the last 10 minutes, and the route reviewers run on now: "DeepSeek Flash on tend-prs", or the stand-in and why Safety's own route is out, or "No reviewer route answers now". A draw from before this build renders without it.
- A Workers draft is unlisted too, so while one is open it counts in Workers' header and sidebar number.

## Comments

- Tests: `StationPage.test.tsx` (a station holding unlisted reviewers reads "3 sessions · 2 live"), `sidebar-model.test.ts` (an unlisted session counts but is no row), `safety/reviewer.test.ts` (health route on a stand-in; 10-minute window), `safety/tend.view.test.tsx` (the health line's words).
- No new daemon procedure or kit field is called, so the station needs no feature detection.
