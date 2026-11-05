# UPK-360 — Follow-ups collect on one Backlog-held ticket that starts its own build when it is big enough or has gone quiet

ID: UPK-360
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-488 (report 208). Follow-ups were filed one ticket each, about 30 a day (215 since 29 Oct, 98 still in Triage, open ones a median 3.7 days old). Nothing started a build by itself, so a batch existed only when Brian asked for one (THE-6882, THE-7113), while small follow-ups also started on their own: `batching.ts` routed a follow-up to the `batch` shape, and file-and-spec's `build` flow started it. Brian wants a queue: one collecting ticket gathers the follow-ups; when it is big enough, or nothing was added for a while, a builder takes it and a new collecting ticket opens. Brian's decision: on a trigger, Backlog adds the collecting ticket to the current cycle and starts it without asking.

## What

- `stations/backlog/follow-up-queue.ts` owns the queue: one open collecting ticket ("Follow-ups batch <n>", Brian's, label `follow-up-batch`) kept in `backlog.follow-up-queue.json`, opened lazily.
- Each loop pass collects every listed follow-up that is opened, not started, has no proposal and holds no "Decisions for Brian": appended to the description with its ask and Done when, closed as a Duplicate with a comment. Keyed by id. A pass collects at most `cap` (bounding Linear writes), so the first passes fold the open backlog oldest first, each collecting ticket filled to cap.
- Triggers from a table, `followUpQueue` settings (`BACKLOG_FOLLOW_UPS_START_AT` 10, `BACKLOG_FOLLOW_UPS_QUIET_HOURS` 24, `BACKLOG_FOLLOW_UPS_CAP` 30). On start: current cycle, then the Start press; `batching.ts` gives a collecting ticket the `queue` shape on the batch path, and its brief lists one commit per follow-up, a stop near 1,200 changed lines, and skipping a follow-up that needs a decision. The builder's `done` report carries `skipped` and `left`.
- When the collecting ticket is Done its follow-ups are marked Done; a skipped one reopens with a "Decisions for Brian" comment, a left one reopens and joins the next ticket.
- `buildShapeOf`'s follow-up row routes `collect` (a follow-up started by hand builds as its own ticket); file-and-spec files a follow-up instead of building it; the spec lane leaves a collecting ticket and a collectable follow-up unspecced unless pressed. Small non-follow-up tickets still batch.
- Linear: a draft's `labels` (found, or created once), and a `duplicate` patch (Linear's duplicate relation and the team's Duplicate state).
- The Backlog page shows the collecting ticket, its count and age, the follow-ups collected per day and how many came from batch reviews. README updated.
- Gap: the spec names "the hold label Backlog already uses"; Backlog has none, so a hold is a proposal waiting or "Decisions for Brian" in the ticket's text.

Tests: `follow-up-queue.test.ts` (three filed open one ticket, appended and duplicated, again does nothing; held ones stay; 10th starts, joins the cycle, 11th opens the next; quiet at 23h/24h; cap 30; merge marks Done but the skipped and the left one, which is re-collected; first-run fold oldest first; batch-review count; reload; `buildShapeOf`), `backlog.test.ts` (a collecting ticket started unspecced goes to a batch Worker briefed one commit per follow-up), `tend.station.test.ts` (a follow-up filed to build is filed and then collected), `sources/linear.test.ts` (labels, duplicate).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
