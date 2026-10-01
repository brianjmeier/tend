ID: PN-01
Status: needs-triage
Type: grilling
Created: 2026-10-01
Spec: backlog/pantry/design.md

# PN-01 — Should Pantry absorb tunnels and clones?

## The question

Pantry (slice 1, tend#466) leases databases to Workers through one lease model: a holder, a resource, a mode, a lifetime, one reaper and one cap. Brian asked whether the same station should own everything a Worker borrows: tunnels (port forwards from the Mac or phone to the devbox) and possibly the clones themselves. Two Opus agents argued it on 2026-10-01. Brian chose to decide later.

- For: [absorb-for.md](../absorb-for.md)
- Against: [absorb-against.md](../absorb-against.md)

## Where the two sides agree

- Ship Pantry slice 1 as it is first.
- A clone is the Worker's working state, so checkout mechanics stay in Workers.
- A tunnel has no holder today, so nothing ever closes it.
- Docker stack handling is duplicated between Pantry (`kinds/supabase.ts`) and the #448 teardown (`lib/clone-services.ts`).

## Where they disagree

1. **Tunnels.**
   - For: tunnels become Pantry's second kind, with one Pantry per machine. The devbox Pantry writes the tunnels it wants, each with its holder, and the Mac Pantry opens and closes them to match.
   - Against: tunnels run on the Mac and belong to whoever is viewing, and requests never cross machines. Instead, add a session id to each tunnel request so that archiving a Worker closes its tunnels.
2. **Clones.**
   - For: Pantry does the accounting (holders, size, services, a budget, and later the spare clones); Workers keeps the mechanics.
   - Against: a hop through Pantry adds its 10-second loop to New worker, Restore and the babysit move. Instead, show one view of everything a Worker holds, without one owner.
3. **Stray stacks.** Pantry's stray report and the #448 teardown judge who owns a Supabase stack by different rules (the instances Pantry started versus bind mounts). One hand-started stack can be both reported and torn down. For says the fix is one owner; against says a shared `lib/docker-projects.ts`.

## Lean (Claude, for when Brian decides)

Take the narrow version first:
- a shared Docker library, which also resolves the conflicting ownership rules;
- tunnels gain a holder and close on archive;
- the Worker card shows everything the Worker holds.

Clone accounting in Pantry would be a later, observe-only slice. Whichever station owns it, compose stacks, dev servers and about 30 clones still have no meter, and the next freeze will come from there.

## Comments
