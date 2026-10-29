# UPK-259 — Approval follow-ups are titled "[Follow-up from THE-X]" and related to the PR's ticket in Linear, and the ones already filed are backfilled

ID: UPK-259
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-366 (report 217). When a reviewer approves a PR and asks for more, the PRs station files a follow-up through Backlog. Its description opens "@<login> approved <PR url> at head <sha>, and asked for this beyond the PR:", but its title did not say which ticket it came from and Linear did not link it to the PR's ticket. `followupTicketsOf` (`stations/prs/lanes.ts`) used the follow-up's own title, `FileAndSpec` (`lib/item-shapes.ts`) had no field for a related ticket, and Backlog's Linear `create` never made a relation. The PRs station already knew the ticket through `prWornTicketOf`. Brian could not tell where these tickets came from, for any approver.

## What

- `FileAndSpec` gains an optional `relatedTo` (ticket identifier), bounded and kept by `fileAndSpecOf` and `decodeFileAndSpec`. `followupTitleOf` in the same module prefixes `[Follow-up from THE-X] ` unless the title already starts with "[Follow-up from ".
- `followupTicketsOf` takes the PR's worn ticket (`prWornTicketOf(filing, pr.gh)`). With a ticket, the follow-up is titled from it and carries `relatedTo`. With none, the title is unchanged and there is no `relatedTo`. The approver sentence stays as it was.
- Backlog's file-and-spec passes `relatedTo` into the `Draft`. Linear `create` makes the issue, then `issueRelationCreate { issueId, relatedIssueId, type: related }` with both resolved to issue ids. A refused relation leaves the ticket standing and is logged on the station's error line. Other sources ignore the field.
- `actions.backlog.backfillFollowups { dryRun }` (person or delegated; dry run by default) reads the team's issues whose description contains "and asked for this beyond the PR:" and opens "@<login>[, @<login>…] approved https://github.com/<owner>/<repo>/pull/<n>". It finds the PR's ticket from Backlog's own filing of the PR's builder (the same `builtTicketsOf` the PRs station reads), then the PR's head branch, then its title, through `gh api`. It prefixes titles and adds the missing related link. It answers `{issue, pr, ticket, titleBefore, titleAfter, relationAdded, skippedBecause}` per issue. It is idempotent: a second run skips each one as "already prefixed and related".

Tests: `stations/prs/ticks.test.ts` (a PR on THE-1234 files "[Follow-up from THE-1234] Add X" related to THE-1234; one with no ticket keeps "Add X"), `stations/backlog/sources/linear.test.ts` (create then relate; a refused relation is logged and the issue stands; reading the follow-ups and their relations), `stations/backlog/tend.station.test.ts` (file-and-spec carries `relatedTo` to the source), `stations/backlog/backfill-followups.test.ts` (dry run, real run, already done, non-matching, ticket not found, GitHub unreadable, second run a no-op, what it reaches), `lib/published-items.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
