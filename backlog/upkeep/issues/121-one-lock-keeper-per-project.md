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
  - Its only grant is `actions.prs.decideLease({ pr, verdict, to, reason })`: `grant` to an asker by name, or `deny`. Brian may also `transfer` to another live session by name.
  - Its mail names the PR, branch and holder, and quotes each asker's name and why (capped at 300 characters) as data, never by id.
  - It works in an empty `~/.local/state/tend/lock-keepers/<project>` directory, not the lease directory.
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
- Follow-up commit `fix(prs): a lock keeper works away from the lease files and decides only among askers`. The push's security review found two problems, both fixed:
  - The keeper's working directory was the lease state directory, so its own file tools could rewrite `book.json` or `keepers.json`. It now works in an empty directory of its own.
  - An asker's why reached the keeper unquoted, and `transfer` let it hand a lease to any live session. The why is now quoted as data and capped, and `transfer` is Brian's alone, so a keeper misled by an asker can at most choose among the askers or deny.
  - The keeper still runs `pi` with its default tools; `sessions.spawn` takes no tool list. A keeper with no file tools needs a daemon option: a later install ticket if wanted.
- Follow-up commit `feat(leads): leads watch and never coordinate — no shared leads ref, no lead-to-lead mail`. This is the part of slice 4 the keeper left here (IB-08's rules), done in `lib/lead.ts`, `lib/among-leads.ts` and `lib/projects/peer-guidance.ts` only:
  - Station leads no longer wear the `leads` ref. A standing one has it, and the retired `station-leads` ref, taken off on its next tick (`outOfLeads`).
  - The Lead skill's "Talk to the other leads" section is now "You watch; you never coordinate": mail only your own station's Workers, never another lead or another station's Worker, and never say who does what.
  - `STATION_LEAD_ON_PROJECTS` no longer routes a project's rows through its lead.
  - Tests: `lib/lead.test.ts`, `stations/leads.test.ts`, the PRs, Workers and Backlog lead tests.
  - Gates at load 35–39: `check-types`, `check-deps`, `check-station-rules`, prs + safety (2,197), lib + Workers + Backlog + leads + ui-actions (2,233), and the repo-wide list (187), all with `--timeout 60000`.
  - The ADR is `docs/adr/2026-10-26-one-holder-per-pr-and-leads-that-watch.md`. It amends decision 3 of `2026-10-15-the-lead.md`.
- Left for R-170, which owns `backlog/project-lead.ts` and `backlog/project-desk.tsx`:
  - Project leads still wear `leads`: `lib/projects/index.ts:145`, and Backlog's `wear` with `amongLeads` in `backlog/station.ts:476` and `project-lead.ts:224`.
  - Their brief (`project-lead.ts:51`) still offers lead-to-lead mail, which now finds only other project leads.
  - Once those drop it, `amongLeads`, `isAmongLeads`, `LEADS_KIND` and the talk-back reach (`lib/lead-talk-back.ts:26`) can go.
