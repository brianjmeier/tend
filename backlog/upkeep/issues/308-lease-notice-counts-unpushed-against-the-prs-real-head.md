# UPK-308 — The 'unpushed work' lease notice counts against the PR's real head, so a checkout that is only behind is never reported as holding work

ID: UPK-308
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-427 (report 172). The PRs station told the lead that the holders of #4222, #4212 and #4193 each held "1 commit … it has not pushed". dusky-mole's checkout of #4222 was one commit behind GitHub, with nothing only it had. `aheadOfVia` (`examples/stations/brian/stations/prs/lease-io.ts`) ran `git rev-list --count refs/heads/<branch> --not --remotes=origin`, which trusts the checkout's own remote-tracking refs. Those go stale whenever the branch moves on GitHub without that clone fetching (station rebase or squash, another session's push, a bundle push). The PR's real head was passed in and never used. A false notice pushes Brian into a reassign he does not need, or scares him off a safe one.

## What

- `checkoutGapVia` counts ahead as `rev-list --count refs/heads/<branch> --not <head>` and behind as `rev-list --count <head> --not refs/heads/<branch>`, where head is the PR head read from GitHub.
- When the checkout lacks the head (`cat-file -e <head>^{commit}` fails) it fetches it read-only (`fetch --quiet --no-tags --no-write-fetch-head origin <head>`, 20s timeout); still missing, both counts are unknown and nothing counts as unpushed. Unknown results are not cached, so the next read tries again; known ones keep the per-key cache with head in the key.
- `HolderLives.unpushed` became `checkouts` (`ahead`, `behind`, either `null` when unknown). Only ahead > 0 keeps a lease; a holder that is only behind is treated like one with nothing unpushed (R-400/R-421 rules).
- The keep ask says "N commits on <branch> not on GitHub". The `leases` read carries `checkout`: "N commits not on GitHub", "its checkout is N behind", both, or "its checkout could not be compared with GitHub".

## Comments

Tests: `lease-io.test.ts` runs the gap against real temp git repos (behind with stale tracking refs, ahead, diverged, missing head with a failing fetch); `lib/pr-leases.test.ts` covers behind-only and unknown holders and the read's words.
