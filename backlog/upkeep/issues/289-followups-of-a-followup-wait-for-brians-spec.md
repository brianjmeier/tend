# UPK-289 — Follow-ups of a follow-up-built PR wait for Brian's spec; only first-generation quick wins build at once

ID: UPK-289
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-408 (report 240). The PRs station reads each approved PR's approvals and asks Backlog to file the follow-ups the approvers asked for. A quick win is specced and built at once, with no human step. The PR that build opens gets approved too, its approvals are read, and its quick wins are built at once again. So a chain could grow with nobody deciding.

`followupTicketsOf` (`stations/prs/lanes.ts`) set `flow: build` for every quick win on every PR. Neither the file-and-spec request nor the Backlog ticket recorded that a ticket was filed as a follow-up, so the PRs station could not tell which PRs were built from one.

## What

- Provenance: `FileAndSpec` carries an optional `filedAs: { kind: "followup"; fromPr; generation }` (`lib/item-shapes.ts`). It is decoded with the request, and an older request without it still decodes. A published ticket carries the same `filedAs` beside its `prs`.
- Backlog keeps a file-and-spec request's `filedAs` for the ticket it files (`stations/backlog/filed-as.ts`, `backlog.filed-as.json`), puts it on the ticket's subject, and publishes it with the ticket, next to the PRs its builders opened. The record is let go once the ticket is done or deleted, the same as build intents.
- PRs reads it with `filedAsOfTickets`, keyed by the ticket the PR wears (`PrFiling.filedAsOf`). `followupTicketsOf` files each follow-up one generation past the PR's ticket. Unknown provenance counts as generation 0. Generation 1 keeps today's flow. Generation 2 and later always files with flow `interview`, and its notes say "A follow-up of a follow-up (from #N): waits for Brian's spec, not auto-built."
- The PRs row keeps a second-generation follow-up's filing after Backlog accepts it. It shows the filing in `followupsForSpec`: "“<title>” waits for Brian's spec: this PR was itself built from a follow-up, so its follow-ups are not built at once" (rendered in `desk.tsx`).

Tests: `ticks.test.ts` (a PR whose ticket is a generation-1 follow-up files its quick win as `interview`, generation 2, and says why on its row; a PR with no provenance files `build`, generation 1), `view.test.ts` (row words), `filings.test.ts` (which accepted follow-ups stand), `published-items.test.ts` (round-trip, old requests), `lib/projects/index.test.ts`, `backlog/published.test.ts` and `tend.station.test.ts` (a filed ticket keeps and publishes `filedAs`, and drops it once done).

## Comments

- Landed in the commit that carries `R-408 · UPK-289`.
- Backlog publishes a ticket outside its filter only while it holds work on it: a build intent, an owed spec or a session. A first-generation quick win keeps its build intent until its ticket is done, so its PR's approvals still find the provenance. A ticket Backlog has stopped holding reads as unknown, which counts as generation 0.
- `stations/prs/squash.test.ts` timed out on its 5 s budget in some runs under machine load, on clean main too. It passes alone, and it touches nothing changed here.
