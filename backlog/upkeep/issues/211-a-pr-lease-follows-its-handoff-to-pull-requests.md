# UPK-211 — A PR lease follows its holder's handoff to Pull Requests, so a waiting asker gets it

ID: UPK-211
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-311. A Workers builder held #4149's lease and handed the PR to Pull Requests with `actions.workers.to-prs`. The handoff took away its actions, so when the fix Worker asked for the lease, the holder had no `releaseLease` left to call. The lease still named the builder and the fixer's push was blocked. The PRs station handed a lease back only from sessions its lane memory counts as settled (`settledOf` in `stations/prs/store.ts`), and it knew about the handoff only while the PR's fix lane still named the adopted session. `grantAsked` grants only an unheld lease, so the waiting ask never got it.

## What

- The PRs station keeps a durable handoff record (`<state>.handoffs.json`): the session that handed each PR over. Adoption writes it. Sending the PR back to Workers clears it, and so does the PR closing.
- At adoption, and on every tick after that, `leases.handOff` hands the lease back from that session through the same path as `releaseLease`. The first live asker gets it and hears so. With no asker, the station holds it. The old holder is told "You no longer hold #N's lease: you handed #N to Pull Requests, and … holds it now."
- Reconcile reads the record too. A session that handed the PR over loses the lease to the station only while it is the holder. It can no longer take the lease back just by sitting on the PR's branch, and the reconcile pass no longer takes the lease from a session that was granted it after the handoff.

Tests: `stations/prs/leases.test.ts` covers two cases. In the first, a session asks while the holder still holds the lease, the holder hands the PR to Pull Requests, and the asker then holds the lease and both are told. In the second, nobody asks, the station holds the lease, and the holder is told once. `lib/pr-leases.test.ts` covers the reconcile rule.

## Comments

- Landed in the commit whose trailer reads `R-311 · UPK-211`.
