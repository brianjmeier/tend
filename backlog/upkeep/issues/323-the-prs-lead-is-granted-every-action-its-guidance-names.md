# UPK-323 — The PRs lead is granted every action its guidance names, starting with releaseLease

ID: UPK-323
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-446 (report 262). tawny-stork asked for #4060's lease; sage-yak, the PRs lead, was done with it and agreed, but its catalogue had no `actions.prs.releaseLease`, only `reassignLease`, which is Brian's press. Its guidance (R-426, UPK-309) tells it to hand a lease Brian gave to Pull Requests on with `releaseLease`, so #4060 waited for Brian.

Cause: `stations/prs/lead.ts` `LEAD_ACTIONS`, the list that grants the lead its actions, left out `releaseLease`. Nothing checked that the guidance and the grants agree, and the same check found two more the skill names but the lead could not call: `leases` (the lease read the same paragraph names) and `requestReview` (which the lead's reviewer rule and its watch acts name).

## What

- `LEAD_ACTIONS` adds `releaseLease`, `delegateLease`, `leases` and `requestReview`.
- `delegateLease` is added because UPK-309 gave the lead's `delegateLease` its own meaning: it ends the hold Brian set, and the next pass grants the oldest asker. The skill now names it next to `releaseLease`, under the same "only on his word".
- `requestReview` keeps its own guard: Safety confirms Brian named the reviewers and the station refuses otherwise (talk-back test). `releaseLease`'s rules are unchanged; joining `LEAD_ACTIONS` also puts the lead's "Brian's own hand" policy on these calls.
- `testing/lead-grants.ts` `ungrantedActions` lists every `actions.<station>.<verb>` a lead's full skill names that its grants leave out. The PRs, Workers and Backlog lead tests assert it is empty.
- A talk-back test: the lead's catalogue lists `actions.prs.releaseLease`, and its release of a lease Brian gave to Pull Requests hands it to the asker.

## Comments

- Fixed in the commit that carries this ticket (trailer `R-446 · UPK-323`). Size: reload.
