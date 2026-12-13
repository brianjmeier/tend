# UPK-522 — CI follows the latest run of each workflow at the head

ID: UPK-522
Status: done
Landed: 44a8fd98f5
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P0

## Why

A finished check still said in progress. An older cancelled run also left a failing job behind when its replacement expanded a matrix.

## How it is proved

Use completion evidence and workflow identity. Cover the old matrix placeholder, a genuine cancellation, concurrent workflows, and a newer run still pending. No green result from an incomplete or unrelated run.

## Reports

Devbox, 4 filings. Last revision and report key prefix for each group

- 12 `8561bad84362`
- 13 `d485c648ed7a`
- 14 `1400a0fef9e0`
- 110 `5da2db962ddb`

## Comments

13 December 2026. The GitHub reader uses completion time and conclusion when a check still says in progress. It groups runs by workflow and event, keeps independent jobs distinct and clears a named block only when all surviving jobs with that name pass. Tests cover jobs that share a display name within one workflow run, the cancelled matrix placeholder, queued checks, empty and partial pages and stacked pulls.

Proof in `toolkits/github/facts.test.ts`.
