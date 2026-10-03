# Pantry restores clone settings without cancelling a current lease

ID: PN-02
Status: done
Type: bug
Created: 2026-10-02
Spec: backlog/pantry/design.md

**Why** — Failed leases and stale cleanup can leave Pantry's settings in a clone or cancel a working database. Brian asked to “fix it, retry it, prevent it.”

**What** — Pantry's clone cleanup restores the original database values, preserves personal edits and a newer configuration, and retries failed restoration without losing its record. Unreadable rosters must not evict active holders; Workers and PRs both show and clear persistent restoration failures. Live deployment and the tunnels/clones decision are separate work.

**How** — Keep the baseline once per canonical clone and Workers as its sole record writer. Protect complete transitions across station bundles, identify each configuration through injected unique IDs rather than the clock, and retain renewal answers until the ended state is durable; verify through the real owners with controlled IO.

**Ref** — `examples/stations/brian/lib/database-writes.ts`, `examples/stations/brian/stations/workers/database.ts`; follow-up to [Pantry slice 1](https://github.com/brianjmeier/tend/pull/466).

## Comments

- 2026-10-03: Implementation and independent closure review are complete. All five recovery findings, separate-bundle locking and same-clock configuration fencing are verified. After rebasing onto current main, the station suite passes 3,294 with four opt-in smoke skips and zero failures; type, dependency/runtime and diff checks pass. Brian authorized publication, the affected setup mirror and one isolated live lease/archive proof. Deployment and live proof are tracked separately in “Decide whether Workers use Pantry, and turn it on” (REL-12); this ticket introduces no core SDK or glossary change. No deployed-data backfill was performed.
