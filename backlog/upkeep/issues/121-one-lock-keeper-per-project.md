# UPK-121 — One lock keeper per project, and restacks told bottom-up

ID: UPK-121
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-159 (report 89), slice 3, on top of the PR lease (UPK-103) and gates (UPK-116). A held lease could only be asked of its holder, and nobody settled two sessions wanting the same PR. Restacks flip-flopped because no one said whose turn it was: #3962 had two owners and then none, and rebases dismissed Charvi's approvals on #3977 and #3580.

## What

- **Code decides most calls** (`lib/pr-keeper.ts`, the ask table):
  - not leased → refused;
  - unheld → granted to the asker;
  - the asker's own → yours;
  - already asked → waiting;
  - held by another → contested.
  The holder hears every ask's why. Only the first open ask on a PR wakes the keeper.
- **When a holder lets go or exits**, code grants the lease to the first open ask whose session is still alive, and tells it. A lease with no live ask is released as in UPK-103.
- **The lock keeper.** One resting session per project:
  - It is spawned the first time a lease in its project is contested, and found again through `leases/keepers.json`, which also holds the open asks.
  - It runs `pi` on the PRs station's guided model, the cheap rung of its model ladder (`DEFAULT_CHEAP_MODEL` when unset); never Opus. `keepAlive: false`, so it rests between contests.
  - Its only grant is `actions.prs.decideLease({ pr, verdict, to, reason })`: `grant` to an asker by name, `transfer` to another live session by name, or `deny`.
  - Its mail names the PR, branch, holder and each asker with their why, by session name, never by id.
  - A decision is fed (`lease to <name> (grant)`, `lease kept (deny)`), and its reason is mailed to every asker, the old holder and the new holder.
  - Only the project's keeper or Brian may decide.
- **Restacks** (`lib/pr-restacks.ts`).
  - When a PR's head moves, the session holding each PR whose base is that PR's branch is told to rebase its own PR onto it.
  - That restack moves its head in turn, which tells the next PR up. So a stack restacks bottom-up, and a PR held by the station, or by no one, is not told.
- **README**: a new "Leases, gates and lock keepers" section in `stations/prs/README.md` covers slices 1–3.
- No daemon or protocol change: reload. The keeper uses `sessions.spawn` and `sessions.send` like the PRs lead.

## Comments

- Landed in the commit `feat(prs): one lock keeper per project, and restacks told bottom-up`.
- Tests:
  - `stations/prs/keeper.test.ts` (5), in the prs testing world:
    - an unheld lease is granted by code without waking the keeper;
    - a contested lease wakes the keeper once for three asks, and its grant is applied, told to all three, fed, and kept on the next tick;
    - a holder letting go grants the first ask by code;
    - Brian may deny;
    - restacking a stack of three tells only the holder above at each step, bottom-up, and never the unrelated PR's holder.
  - `lib/pr-keeper.test.ts` (4): the ask rows, the keepers' book codec, the verdict rows with their refusals, and the restack table: lowest first, station holders skipped, no move no notice.
  - `leases.test.ts`: a held lease's ask now answers `asked`.
  - `ui-actions-agent-callable.test.ts` exempts `decideLease` as a lock keeper's own act.
- Gates at load 26–30:
  - `check-types`, `check-deps` and `check-station-rules`;
  - the prs suite: 2,045 pass. The two `properties.test.ts` "old base ref" cases exceed Bun's 5s default at this load and pass 15/15 with `--timeout 60000`, as noted in UPK-103;
  - lib + safety + ui-actions: 1,218 pass;
  - the repo-wide station-source list: 187 pass with `--timeout 60000`.
- The keeper is spawned on first contest, not on the first lease in a project: a project whose leases are never contested never pays for a session.
- Slice 4 (the project view and the lead) moved to R-170.
