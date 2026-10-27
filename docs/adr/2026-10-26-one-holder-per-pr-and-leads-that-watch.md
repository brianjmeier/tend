# One holder per PR, gates that lock, and leads that watch

Date: 2026-10-26
Status: accepted. Brian's rulings of 2026-10-26 on report R-159:
- "A project lead is a high-level overview that never coordinates work."
- Locks are dynamic, held by one small lock keeper per project.
- "Only one party ever pushes to a remote branch."
- Gates are real locks.
- Each PR's lease holder restacks its own PR.
- Leads stay, redefined: cheap, cross-session, and as easy to spawn as a Worker. This replaces the retirement of leads in IB-08 and IB-09.

On the pushes that looked like they came from outside Tend: "they didn't happen from outside tend, we are just not detecting them correctly because the pr station did them, not an agent."

This amends [the Lead](2026-10-15-the-lead.md): decision 3, on who speaks to a Worker, and the shared `leads` ref. It builds on [peers by shared ref](2026-10-15-peers-by-shared-ref.md) and [mail among a ref](2026-10-15-mail-among-a-ref.md).

## Context

Between 22 and 26 October, Workers and the PRs station kept rewriting each other's pull requests:
- #4058 merged seven minutes after `/preview`, before its attack round ran.
- Drafts #4060 and #4067 took commits that no one in their lane made.
- #3962 had two owners, then none.
- Restacks flip-flopped, and rebases dismissed approvals.

The PRs station's own writes (update-branch, auto-merge, set-draft, the promotion stack's rebase) ran under Brian's gh account and left no record an agent could read.

The only ownership was the babysitting claim. It covered only the sessions that asked for it and bound no push. Gates lived in briefs, and a brief cannot hold a merge.

The only cross-PR overview was a session reading transcripts on a timer. Every lead joined a shared `leads` ref each tick, and leads mailed each other, so overview kept sliding into coordination.

## Decision

1. **One holder per PR.** `lib/pr-leases.ts` keeps a lease for each of Brian's open PRs in station state: `~/.local/state/tend/leases/book.json`, written only by Pull Requests.
   - The holder is a session or a station, chosen by a table. A Worker on a draft's branch holds it. Hand-off moves it to the station.
   - When the holder exits, a draft is let go and a PR out of draft goes to the station.
   - Safety reads the same book. It refuses any other session's push to a leased branch, and any push it cannot read while others hold leases. There is no second list.
2. **The station obeys leases too, and every write is fed.**
   - The station's own writes go through `leaseGuarded`. It writes when it holds the lease, when the holder delegated that verb, or when Brian pressed it. Otherwise it mails the holder and writes nothing.
   - Every write and every head move is appended to `leases/feed/<project>.jsonl` as `{pr, at, by, what, fromHead, toHead, newWork}`. A move no one recorded is fed as `unattributed`, and the holder hears of it.
   - The feed is what overviews read, so a rebase is not taken for new work.
3. **Gates are locks.**
   - A gate `{name, until}` on the lease waits for a file under the Workers state directory or for a named check. The holder or Brian sets it.
   - While it is open, the PR stays a draft with auto-merge off, any drift is put back and fed, and merge is refused by the gate's name.
   - It lifts when code sees its condition met, or when Brian lifts it.
   - A gate protects against drift, not against a holder forging its own evidence.
4. **One lock keeper per project; code decides the rest.**
   - Code grants an unheld lease to whoever asks. It hands a released lease to the first open ask, and sends restack notices.
   - Only a contest wakes the project's keeper: two sessions wanting one PR, or one asking for a lease another holds. The keeper is a resting `pi` session on the PRs station's cheap guided model, spawned on the first contest and found again through `leases/keepers.json`.
   - Its one grant is `decideLease`: grant to an asker, or deny, always with a reason everyone involved reads. What an asker wrote reaches it quoted, as data.
   - It works in an empty directory of its own, away from the lease files.
   - Brian may decide in its place. Only he may transfer a lease to a session that did not ask, so a keeper misled by an asker's words can at most choose among the askers.
5. **Each holder restacks its own PR.** When a PR's head moves, the session holding each PR stacked directly on it is told to rebase its own PR. That restack moves its head, which tells the next one up. A stack restacks bottom-up, and no one touches a PR they do not hold.
6. **Leads watch; they never coordinate.**
   - Leads wear no shared `leads` ref and do not mail each other. A standing station lead has the ref taken off on its next tick.
   - A lead's skill no longer tells it to find or mail other leads. A station lead does not route a project's rows through the project's lead.
   - Who works on what is never a lead's mail: it lives in station state, in the leases and the keeper. This amends decision 3 of the Lead ADR: a lead may still mail a Worker as itself, but never to say who does what.

## Consequences

- Ownership has a single source of truth, the lease book. Safety, the PRs station and any overview read it. Routing is not kept in any agent's memory.
- Contests cost a cheap session only when they happen. A project whose leases are never contested never spawns a keeper.
- The project view and the redefined lead (R-170) read the feed and the lease book. The feed's shape is stable: `{pr, at, by, what, fromHead, toHead, newWork}`.
- Project leads still wear the `leads` ref through `lib/projects/index.ts` and Backlog's lead tending (`backlog/station.ts`, `backlog/project-lead.ts`), and their brief still offers lead-to-lead mail. Those files are R-170's. Once they drop the ref, `lib/among-leads.ts`, `LEADS_KIND` and the talk-back reach on it (`lib/lead-talk-back.ts`) can go.
