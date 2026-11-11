# UPK-397 — A lease holder can decline a station write, and the PRs station stops retrying "mark ready"

ID: UPK-397
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-541 (report 250). On #4429 the PRs station wanted to mark the draft ready, but Worker e10dd23a held the lease. The station asked it (`lease-ask-4429-ready-5508814`), and the Worker, whose brief allows drafts only, declined in plain words. No verb recorded a decline. The approved self-review's settlement called `readied`, whose guarded `setDraft(pr, false)` threw `LeaseHeld` on every pass. That throw was recorded as retryable station trouble, so after 5+ failures from 05:55Z the station mailed an unrelated session, which handed it to the Lead. The ask words (`leases.ts` `askWords`) offered only "do it yourself" or `delegateLease`.

## What

- New holder verb `actions.<prs>.declineLease({ pr, verb, why })`. Only the lease holder may call it. It records `{ verb, why, by, at, head }` in the lease's new `declined` list and mails nothing back. A new head, or the lease changing hands, clears it.
- In `leaseGuarded.admitted`, a write the holder declined at this head throws `LeaseDeclined` (a `LeaseRefusal`) without asking again.
- `readied` returns a `LeaseRefusal` instead of throwing it. The self-review settlement records the review as handled with the refusal on the row, `readyAnswered` does the same, and the ladder's mark-ready runs through `readied`. The rebased undraft already writes a row error and does not retry.
- So that a holder letting go still ends with a ready PR, the station remembers drafts whose ready was refused at a head. Once `writeOf` lets the station write "ready" without asking, the next pass marks them ready (phase "readying PRs their holder let go"). Shortcut: the memory is in-process, so a restart drops it. The ladder's mark-ready rung still covers a stalled draft after that.
- `askWords` names `declineLease`. `PR_SESSION_ACTIONS` (Worker grants) and `FIXERS_ONLY_ACTIONS` include it.

Tests: `lib/pr-station/leases.test.ts` ("a holder that declines a write"; "once its Worker lets go…" now expects no station trouble), `stations/workers/tend.station.test.ts` (a Worker is granted `declineLease`), grant lists in `worker-capabilities.test.ts`, `workflow-node-tree.test.ts`, `read-actions-access.test.ts`, `ui-actions-agent-callable.test.ts`.

## Comments

- Landed in the commit whose trailer is `R-541 · UPK-397`.
