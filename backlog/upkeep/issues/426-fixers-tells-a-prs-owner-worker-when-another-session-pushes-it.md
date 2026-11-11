# UPK-426 — Fixers tells a PR's owner Worker, and its Lead, when another session pushes it

ID: UPK-426
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-569. The Fixers self-review of #4437 pushed cb6281b52, a behaviour-neutral simplification. Nobody was told: not nimble-wombat (the PR's owner Worker), not the Lead. The push dismissed CodeRabbit's approval, and the Fixers Lead had to dig through reflogs to find who pushed it. Brian: simplification pushes are intended; the owner should be notified. The station recorded the push in the lease feed (`newWork: true`) but told only a session lease holder, and on #4437 the station held the lease.

## What

- `lib/pr-station/push-notice.ts`: `ownerPushesOf` picks, from the feed's attributed pushes, the PR's owner Workers. These are standing Workers on the roster, other than the station's own sessions, that wear the PR's ref or have its branch checked out. It leaves out the pusher's own sub-Workers and a lease holder that the holder rule already tells. A push by an owner tells nobody. `pushMailsOf` writes the mail: the old and new head, who pushed it and why (`a self-review simplification` for the self-review lane), the commit subjects, the diffstat, and what follows: fetch, re-run your gate, and the review bot's approval may be dismissed. Each owner's supervisor gets the same mail, headed `<owner> works on #N and was told:`. With no supervisor, the Fixers Lead gets it.
- `leases.ts` `reconcileOn` sends these after each reconcile, resolving everyone from station records. The self-review brief names no one.
- `lease-io.ts`: `LeaseSessions.workers` lists each standing roster Worker with its supervisor, launch refs and branches.
- `Io.github.pushed(base, head)`: GitHub's compare lists the subjects and the diffstat. When it fails, the mail still goes out and says so.

Tests (`lib/pr-station/leases.test.ts`, "a push to a PR by someone other than its owner Worker"):

- A self-review session's push mails the owner Worker the head, the commit subjects, the diffstat, the pusher and "a self-review simplification".
- With a supervisor, the supervisor gets the same mail. Without one, the Fixers Lead does.
- A push by the owner itself mails nobody.
- Commits GitHub cannot list still leave the owner told.

## Comments

- Fix: see the commit whose trailer names R-569 · UPK-426.
