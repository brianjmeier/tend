# UPK-148 — Backlog asks about due dates only on projects Brian leads

ID: UPK-148
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-235 (report 104). Backlog's due-date pace check asked Brian how to reprioritize or simplify "Client Reporting Pilots" (due 2026-10-14, THE-5697), a project he does not lead. The Linear source read projects as `{ id name targetDate }` with no lead, and `dueDates()` built a due date for every team project with a target date or dated tickets, whoever led it.

## What

- `TEAM_QUERY` reads each project's `lead { id }`; `decodeTeam` keeps it as `leads` (project id → lead user id, or null).
- `DueDate.project` carries `lead: string | null`, filled by `dueDatesOf`.
- `dueDates()` keeps only projects whose lead is the viewer: other people's projects and projects with no lead are dropped, ticket due dates on them too. The pace check in `due-dates.ts` stays unaware of leads.
- Memory of earlier asks is left as is; the next pass just does not ask again.

Tests: `sources/linear.test.ts` — three overdue projects led by the viewer, by someone else and by nobody; `dueDates()` returns only the viewer's, and a due-dates pass over it asks one question.

## Comments

- Fixed in the commit that adds this ticket (fix(backlog): ask about due dates only on projects Brian leads).
