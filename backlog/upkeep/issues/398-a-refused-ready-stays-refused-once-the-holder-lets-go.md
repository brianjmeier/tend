# UPK-398 — A ready the lease holder refused stays refused once the holder lets the lease go

ID: UPK-398
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-542 (report 251). On #4429 the lease holder declined the station's "mark ready" ask three times, because its brief allows drafts only, then released the lease at about 06:32Z. At 06:33:52Z the station marked #4429 ready by itself. R-541 (UPK-397) had added `readyLetGo` in `lib/pr-station/store.ts` (phase "readying PRs their holder let go"). It remembered each PR whose ready was refused (`readyRefused`) and called `readied()` once `writeOf(book, n, "ready", …)` no longer asked, which is exactly what happens on a release. A decline recorded with `declineLease` was also cleared when the holder changed (`withHolder` and `reconcileLeases` in `lib/pr-leases.ts`), so it did not stop this either.

## What

- `readyLetGo`, its phase and `readyRefused` are gone. A lease refusal settles that head's self-review for good. The PR stays a draft, with the reason on its row, until the holder or Brian marks it ready, or a new head's own self-review does.
- A decline recorded with `declineLease` stays on the PR's head when the lease is released or changes hands. Only a new head clears it, and `declinedOf` matches by verb and head, whoever holds the lease now.

Tests: `lib/pr-station/leases.test.ts` "a ready its holder refused stays refused once the holder lets go". A ready refused as `LeaseHeld`, and separately with `declineLease`, is never marked ready over two passes after the release, and the reason stays on the row. A new head's approving self-review with no lease held still marks the PR ready. R-541's test "once its Worker lets go, the draft's self-review is recorded…" is removed.

## Comments

- Landed in the commit whose trailer is `R-542 · UPK-398`.
