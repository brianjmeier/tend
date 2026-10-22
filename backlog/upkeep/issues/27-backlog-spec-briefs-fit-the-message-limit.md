# UPK-27 — Backlog's spec and spec-review briefs fit the message limit, like its build brief already does

ID: UPK-27
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Backlog could not start the spec lane for THE-6161 (17782 bytes) or
THE-6157 (18570 bytes): `A message body is at most 16 KiB` (R-77, R-78,
report 61). It retried each five times before handing it on. In
`examples/stations/brian/stations/backlog/briefs.ts`, `specBrief` carried the
ticket body, and on a revision every finding plus the whole earlier spec,
without measuring them. `specReviewBrief` also carried the whole spec under
review. Only `buildBrief` fitted itself to 12 KiB. The lane store then counted
the daemon's size refusal as a retryable start failure, so retrying could not
help.

## What

- `fitBrief(compose, size, parts)` in `briefs.ts` composes a brief whole. While
  the brief is over `BRIEF_MAX_BYTES` (12 KiB), it cuts the named parts in
  order, each to the longest head that still fits. All three briefs use it.
- Spec brief cut order: the earlier spec (replaced by "The spec it judged is
  the ticket's last spec comment: read it with `actions.backlog.read`."), then
  the ticket body, then words left by others. Each finding is capped at 600
  characters with `… (cut)`.
- Spec review brief: the spec under review stays whole while it fits. When it
  does not, its head is kept and the brief says to read the rest as the
  ticket's last spec comment.
- `lib/lanes/store.ts`: a start refused because a message body is too large
  throws `CannotRetry`. The station hands it on after one try, and it waits at
  the ladder's widest step from the first try (`troubled` in `memory.ts`).

## Comments

Fixed by the commit containing this ticket,
`fix(backlog): spec and spec-review briefs fit the message limit` (reload).

Red first: the 15 KB-earlier-spec revision and the 20 KB spec-review tests in
`briefs.test.ts` failed, and the lanes store test saw five refused starts
instead of one. The build-brief fitting tests still pass.
