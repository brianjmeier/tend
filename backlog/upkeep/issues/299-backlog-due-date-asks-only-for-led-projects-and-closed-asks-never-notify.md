# UPK-299 — Backlog's due-date questions reach Brian only for projects he leads, once per project and date, never for a past date, and a closed one never notifies again

ID: UPK-299
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-418 (report 248). On 2026-10-30 a desktop notification from "Backlog lead" asked how SALES ENABLEMENT PLANNING should be reprioritized to make 2026-08-28. Brian is not in that project, it has no lead, and the date was two months past. The devbox held three open asks for that one project and date, and seven more due-date asks on other projects.

- `createDueDateAsks` (`examples/stations/brian/stations/backlog/due-dates.ts`) never withdrew an ask it had raised. When issue 148 limited asks to projects Brian leads, the asks raised before it stayed open.
- `atRiskOf` counted a past date as "0 working hours left" and asked about it.
- A re-ask after the open count dropped left the earlier ask open. An unreadable asked file started empty and asked again, beside the asks still open on the board.
- `AskNotices` (`packages/renderer/src/shell/AskNotices.tsx`) remembered only the asks open in the last listing. When a remote machine left the listing and came back, possibly from a stale snapshot showing a closed ask as open, each of its asks looked new and raised a desktop notification again.

## What

- Asks still go only to projects whose lead is Brian (`lead === viewer` in `sources/linear.ts`, unchanged).
- `atRiskOf` skips a date whose working day has ended: a past date is never asked about.
- Each pass reads the open asks the Backlog station raised (`dueBoardOf`) and reconciles them with the asked file:
  - It withdraws, with a plain reason, every due-date ask that no longer qualifies: not led, no longer at risk, or date passed. It drops those asks from the file.
  - It withdraws the earlier ask before asking again with fewer open tickets.
  - It adopts an open ask whose question matches an at-risk project:date the file does not hold, so an unreadable file asks nothing twice. It withdraws duplicates down to one.
- `withdrawAsk` is feature-detected. On a Tend without it, nothing is withdrawn and asks are raised as before.
- `AskNotices` keeps every ask key it has ever listed, open or closed, across reconnects, and notifies only for a key it has never seen. The first listing after a reconnect still raises nothing.

Tests: `due-dates.test.ts` (not led withdrawn, past date, re-ask withdraws, unreadable file, duplicates, no `withdrawAsk`, `dueBoardOf`), `sources/linear.test.ts` (its clock moved before the date), `AskNotices.test.tsx` (a closed or already-raised ask replayed from a machine's snapshot, then a new one notifying once).

## Comments

Landed in the commit carrying `Upkeep: R-418 · UPK-299`.
