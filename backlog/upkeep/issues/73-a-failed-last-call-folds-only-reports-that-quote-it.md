# UPK-73 — A failed last call folds a report only when the report quotes its answer

ID: UPK-73
Status: done
Type: bug
Created: 2026-10-25
Project: upkeep

## Why

Report R-132 (the Upkeep keeper). On the devbox, the Lead Worker filed four unrelated reports on 10-25 (the weekend Safety outage, hourly wall-passed retries, refused ADR fixes reported as working, the #76 fix mail arriving early). All four folded into report 12, "Pantry can't start any new database", from 10-16.

`foldOf` in `apps/daemon/src/reports/reports.ts` took the filer's last call as the fold key whenever it failed, without the `quotes(input, call)` check earlier calls get. The Lead Worker's last call was a refused `actions.workers.readWorkerTranscript`, so every report it filed got report 12's key. Commit a103095d fixed this for earlier calls only.

## What

- A failed call, last or not, becomes the fold key only when the report's title, tried, happened or evidence quotes its answer. Otherwise the fold falls back to the evidence key, or to no fold.
- Stored reports are read as before; report 12's existing filings are split by the keeper by hand.

Tests in `apps/daemon/src/reports/reports.test.ts`: two unrelated reports after a failed last call get their own numbers, and one quoting the answer still folds; a report with no failed call folds by evidence, even when another filer's last call failed.

## Comments

- Landed in the commit `fix(daemon): a failed last call folds a report only when the report quotes its answer`.
