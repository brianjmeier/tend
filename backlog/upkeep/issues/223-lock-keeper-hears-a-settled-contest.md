# UPK-223 — The lock keeper hears when a contest settles, and a late ruling is harmless

ID: UPK-223
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-327 (report 130). The guest-saml lock keeper was woken for lease contests that had already settled by themselves. A contested ask is mailed to the keeper (`leases.ts` `ask`), but the reconcile pass grants a freed lease to its first ask (`grantAsked`) and a release hands it to the first ask (`passedOn`), both clearing the asks, while the keeper's mail stays queued. `decideLease` then refused: on #4107 "#4107's lease is free; ask for it and code grants it.", on #4101/#4102/#4106/#4108 "no one is asking", and on #4109 a deny came back with the asker already holding the lease. Each wake cost a full investigation and ended in a refusal.

## What

- When code settles a contest (a freed lease granted to its first ask, a release or hand-off passing it to the first ask), the station tells the project's keeper "#N is settled: <holder> holds it since <time>; nothing to decide." under a `lease-contest-N-settled-…` request id. Withdrawing the queued ask is not possible: `sessions.withdrawMail` refuses a standing session's mailbox.
- `decideLease` on a settled contest (lease free, no asks left, or `to` already holds it) answers `{ pr, settled: true, holder, since, note: "already settled; your ruling changed nothing" }` and moves nothing. Brian's `transfer` is unchanged.
- The keeper's wake says a "settled" note needs no ruling.

## Comments

- Fixed in the commit that adds this ticket (`fix(prs): …`, trailer `R-327 · UPK-223`).
