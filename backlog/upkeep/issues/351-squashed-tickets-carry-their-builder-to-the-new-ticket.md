# UPK-351 — When tickets a Worker is building are squashed into another, Backlog tells the Worker and moves its work to the new ticket

ID: UPK-351
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

R-479 (report 201). A batch Worker built THE-7082, 7081, 7079, 7076 and 7093 into draft PR #4313. While it worked, they were set to Duplicate with "Squashed into THE-7113: one PR." Nothing told the Worker. All five `backlog.report` calls were refused with "No current Backlog assignment belongs to this session.", and THE-7113 showed no builder, so its items could be built twice.

The Linear source read a Duplicate ticket as done, so it was gone from the board. Backlog's cleanup lane (`isGone`, `hasSession`) then returned `retired`, which wipes every session and binding on the ticket. That included the running builder's start binding, so `assignmentOfSession` found nothing. The source never read which ticket the duplicate went into.

## What

- The Linear source reads `duplicateOf` on a Duplicate ticket. It takes Linear's `duplicate` relation first. If there is none, it takes the first ticket named in the latest "Squashed into <ID>" or "Duplicate of <ID>" comment. `said` is the comment naming that ticket, if any.
- `closing.ts` is a rules table for a gone ticket's builder: `carry` when a builder runs and the ticket was squashed, `tell` when a builder runs and the ticket closed some other way, and `none` otherwise. The cleanup lane acts on that row before it retires anything.
- `carry` moves the builder's session onto the canonical ticket X through the lane store's new `carry`. That is a credited assignment on X's start route, whose ids are `start:X` (while X still owes its start) and `carried:<old>`. The ledger records where the work came from, X shows the session as its builder, and X's Start asks for no second Worker. When X already has a running builder, the carried handle reports through it. One pass mails each Worker once: "<old ids> were squashed into X ("<comment>"). Keep your branch and PR; file your reports on X…". It also comments on X that the Worker carries their work with its branch and PR.
- `backlog.report` naming a squashed ticket or X is taken as a report on X, and the answer says so. A batch Worker may name X itself.
- `tell` mails the Worker once: "<id> was closed (<state>) while you built it, so its report has nowhere to go. Stop, and say what you built in your reply." A report on that ticket is refused for the same reason.
- `builders.workerOf` names a handle's batch Worker, so mail reaches the real session.

Tests: `backlog.test.ts` ("a ticket closed under its builder": squash mid-batch, no second builder on X, cancel, restart), `sources/linear.test.ts` (relation, comment fallback), `builders.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
