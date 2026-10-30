# UPK-307 — A PR lease whose holder is archived goes free on the next reconcile, wherever and however the holder was archived

ID: UPK-307
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-423 (report 170; related 158, 163). The PRs lead sage-yak could not push Brian's approved Pack 2 consolidation onto #3605. Safety answered "bf6f1418-… holds #3605's lease". That holder, session `sess-2a786581-a62f`, was a background Worker that gilded-egret delegated and later archived with reach "tree". Mail to it was refused as archived, so only Brian's `reassignLease` could free the PR.

`reconcileLeases` (`lib/pr-leases.ts`) frees an archived holder's lease only when the holder appears in `HolderLives.archived`. `leaseSessionsOf` (`stations/prs/lease-io.ts`) filled that list from Workers roster entries flagged `archived: true`. A holder outside that roster, or one whose entry was never flagged, was never in the list. When Tend answered "gone" for such a holder, the lease was dropped silently, with no feed entry and no notice. When Tend's answer was not "gone", the life seam judged the holder still running. Nothing released a lease when the Worker was archived, either. Workers' archive path and the PRs fixer retirement both archived the session and left its leases to a later pass.

## What

- `leaseSessionsOf` decides by each holder's own state. A held session that Tend answers "gone" for by id (`sessions.await`) is archived, whether or not any roster or glance list names it. A roster entry flagged archived counts as before. The supervisor still comes from the holder's roster entry when there is one.
- `leaseIoOf.sessions` rewrites a holder recorded by a Worker id (a roster slot) to that Worker's session id, keeping the Worker id as its display name, so every lookup goes by session id.
- `reconcileLeases` answers `forLead` as well. Each archived drop gives the PR's lead one notice ("#3605's lease is free: <name> was archived.") under a request id keyed by the PR, the holder and the lease's `since`, so it is sent once. The drop keeps its one "lease to … was archived" feed entry. Where the lease goes follows R-421: the oldest live asker, otherwise the station.
- `lib/lease-release.ts` holds `releaseLeasesOf`. Before a session leaves, it releases every lease that session holds through `actions.<prs>.releaseLease`, invoked as that session, which is the release the session itself would use. Worker delegation's `end` calls it before it archives or deletes a landed Worker, so a reach "tree" archive releases each Worker's leases at archive time. The PRs fixer's `stop`/`retire` calls it too. A refused release or an unreadable book is warned and the archive goes ahead; the next reconcile still frees the lease.

Tests: `pr-leases.test.ts` (one feed entry and one lead notice per archived drop, none on the next pass; a live holder keeps its lease), `lease-io.test.ts` (a gone holder outside every roster is archived; a rostered gone holder keeps its supervisor; a Worker-id holder resolves to its session; a running holder outside the roster stands), `leases.test.ts` (a holder archived away from every roster frees #4058 to the station on the next pass, the lead hears once, and the push guard lets the lead push), `worker-delegation.test.ts` (a supervisor's reach "tree" archive releases each Worker's leases just before its session is archived, deepest first), `io.test.ts` (a retired fixer releases only its own lease before it is archived), `lease-release.test.ts`.

## Comments

- Landed in the commit that carries `R-423 · UPK-307`.
- The devbox lease book and the PRs station log could not be read from this Mac (ssh timed out), so the exact path the 14:00Z pass took is not confirmed. The code shows two ways a gone holder kept its lease. In one, the roster entry was not flagged archived and the drop was silent. In the other, `sessions.await` threw rather than answering "gone", and the life seam then reads the holder as running (`runningOrUnread`). This build does not change that second fallback: a transient read failure must not take a live session's lease. Releasing at archive time covers it for Workers and fixers. Any other leftover still needs the next pass to read the holder as gone.
- R-421 had landed, so a freed lease goes to the oldest live asker, otherwise to the station. It never goes to a supervisor that did not ask.
