# For: Pantry owns what a Worker borrows

Advocate's case, 2026-10-01. Read against `feat/pantry` (worktree `.claude/worktrees/pantry`, head `ff28a3ba9`). Paths below are under `examples/stations/brian/` unless they start with `docs/` or `backlog/`.

**Position.** Tunnels: yes, as Pantry's second kind, now. Clones: yes to *accounting* (holder, size, services, budget) and to spares as a pool; the checkout mechanics stay in Workers until accounting shows they should move.

## 1. The model already exists. Only databases use it

Pantry slice 1 built a general lease ledger and gave it one customer:

- **Lease** = `{ id, instance, mode, holder: { station, slot, sessionId }, grantedAt, renewedAt }` (`stations/pantry/pool.ts:52-62`).
- **One reaper**: unrenewed leases expire (`pool.ts:320-325`), and what nobody holds is put away after a grace period (`pool.ts:327-351`).
- **One budget**: `maxInstances: 15`, plus a queue and a refusal past `maxWait` (`pool.ts:76-82, 217-222, 266-269`).
- **One strays report** with a person-only Stop (`pool.ts:406-412, 425-429`).
- **One page** showing instances, leases, the queue and strays (`pool.ts:353-378`).
- The design already plans `kinds/<kind>.ts` as `{ digest, spawn, health, connect, teardown }` (`backlog/pantry/design.md:53`), and slice 3 plans "Pantry per machine (Mac)" (`design.md:65`).

## 2. The duplication today

| Concern | Databases (Pantry) | Tunnels | Clones |
| --- | --- | --- | --- |
| Holder | `Lease.holder` (`pool.ts:56`) | **none**: a bare `open 3000` line (`lib/tunnel-requests.ts:31-35`) | inferred from the roster, the board and `heldElsewhere` (`lib/clone-in-use.ts:31-44`) |
| Release on archive | `databases.release` in the remove hook (`stations/workers/station.ts:485`) | **none**: the same hook (`station.ts:476-489`) never closes a tunnel | `discardOrKeep` / `reclaimOrRetain` (`lib/clone-disposal.ts:66-126`) |
| Reaper / backstop | renew + TTL (`pool.ts:320-325`) | **none** | `drafts.reap`, `trimSpares` (`station.ts:427-428`, `lib/workspace-spares.ts:64`) |
| Budget | 15 instances | none | spares keep 1 (`workspace-spares.ts:1-5`); clones are **uncapped** (30 on disk today, `design.md:9`) |
| Who owns a Docker project | `driver.strays(held)`, keyed by the `com.supabase.cli.project` label (`stations/pantry/kinds/supabase.ts:170`) | n/a | `stopServicesIn` reads the **same label** but infers ownership from bind mounts (`lib/clone-services.ts:11, 50`) |
| Transport | `tend.requests` | an append-only mailbox file over ssh (`stations/tunnels/controller.ts:64-77`) | in-process |

What the table shows:

- **Two readers of the same Docker label disagree about who owns a project.** A `supabase start` run by hand inside a clone appears as a Pantry stray *and* gets torn down by `clone-services` on archive. Neither knows the other acted.
- **Tunnels have no holder.** That is why nothing can release them. The tunnels README says so: "The Worker has no way to read that outcome itself" (`stations/tunnels/README.md:41-43`). A forward a Worker asked for outlives the Worker indefinitely.
- **Resource kinds already reach into each other, and nobody owns the rule between them.**
  - Pantry's monorepo adapter writes `.env` into the clone (`lib/database-config.ts:30-39`).
  - `managed-workspaces.ts:111-121, 219` treats any ignored non-build file, "a local `.env`" by name, as work that keeps the clone (`CLONE_RETENTION.ignoredLocalFiles`).
  - As far as I can read, a database lease therefore turns the clone's reclaim on archive (`worker-lifecycle.ts:162`) into "retained". I found nothing in the PR that undoes this when the lease is released.
  - One owner of both kinds would know it wrote that file and would take it back on release.

## 3. How it would have helped today

Pantry slice 1 already fixes the proximate cause, the Supabase stacks. Be honest: absorbing more would not have stopped *this* freeze any sooner.

It does three things for the *next* freeze:

1. **Memory is not Supabase-only.** The other consumers have no meter:
   - compose stacks run in clones (today's stray `checkout-fake-gcs-1`, `design.md:53`);
   - each clone runs a `next dev`;
   - there are 30 clones (`design.md:9`).

   Slice 2's "memory budget from `docker stats`" (`design.md:64`) can only be a budget if one owner sees every consumer. Otherwise it is a Supabase budget that stays silent while clones exhaust the box.
2. **One page answers "what is held, and by whom?"** Today that is split across Pantry's page, Workers' clone fold, the Tunnels region and `docker ps`.
3. **One "release everything this holder had" call.** The remove hook would make a single `release { holder }` request (the shape already exists, `pool.ts:285`) instead of three unrelated cleanups. One of those cleanups, tunnels, does not exist today.

## 4. The machine split

Requests are per-daemon: "`to` must name a station in this daemon's document" (`docs/architecture.md:104-105`). That is why tunnels use a mailbox.

**Proposal: one Pantry per machine. Each kind declares the machine it runs on.**

- **On the devbox**, Pantry holds `supabase`, later `fake-gcs`, and the clone ledger.
- **On the Mac**, Pantry holds `tunnel`, because the IAP `ssh -L` listener must live there (`stations/tunnels/README.md:9-11`).
- **A Worker asks the Pantry on its own machine**, as it does today.
  - A tunnel lease on the devbox is a *ledger entry* there: holder, port, the lease it serves.
  - The devbox Pantry publishes the **desired set** to the mailbox path: "these ports, for these holders".
  - The Mac Pantry reconciles toward that set: it opens what is missing and closes what is no longer wanted.
- **This beats today's command log.** A tunnel closes because its lease went, not because someone remembered to write `close 3000`. It also follows Pantry's port blocks (`55000 + 100·n`, `design.md:83`): "tunnel my database" can be a lease on the database lease.
- **The cross-machine hop stays a file over ssh.** That is today's seam, made idempotent. Core changes: none.
- **Cost conceded:** two Pantry pages unless the view merges them.

## 5. What moves and what stays

**Moves to Pantry:**

- Tunnels.
  - `requestTunnel` / `releaseTunnel` (`station.ts:82-98`) become `tunnel { port }` / release through the same lease protocol as `database`.
  - The Tunnels station becomes Pantry's Mac half, keeping `tunnel-script.ts` unchanged.
- Clone accounting: holder, `size()` (`managed-workspaces.ts:230-235`), services, and a clone count against a budget.
- The single strays report across `supabase` and `compose` labels. This replaces the two ownership theories with one.
- Spares, later. `workspace-spares.ts` is already a pool: pre-warmed, claimed atomically, trimmed. That has the same shape as an idle shared instance.

**Stays in Workers:**

- `prepare` and checkout mechanics (`worker-launch.ts:181`). A Worker's clone is its cwd from spawn onwards, and drafts depend on it (`lib/worker-drafts.ts`).
- The retention judgment on local work (`managed-workspaces.ts:198-228`). It is Workers' rule about Workers' work.
- The repository adapters (`configure`), per decision 2 (`design.md:70`).

The law is respected:

- **Pantry is trusted station code.** Core interprets nothing.
- **Absorbing also forces a generality fix the law wants.** Today Pantry hard-codes one client: `workers: string` (`pool.ts:94`) and "Only the Workers station asks Pantry" (`pool.ts:386`). A holder-generic lease is the "generic primitive over workflow-shaped fields" test.

## 6. Migration in slices

| Slice | What it does |
| --- | --- |
| **A0** | Ship PR #466 as it is. Nothing here blocks it. |
| **A1** | Extract `kinds/supabase.ts` behind the kind interface (`design.md:53`). Generalise the holder (drop the Workers-only refusal). |
| **A2** | Add the `tunnel` kind: a devbox ledger plus desired-set publication; the Mac Pantry reconciles. Release tunnels in the remove hook through `release { holder }`. Retire the mailbox command grammar (`devbox-mailbox.ts`). |
| **C1** | Observe clones read-only: Pantry lists clones with holder, size, services and retention. No behaviour moves. Unify strays across both labels. |
| **C2** | Add a clone budget: refuse or queue a new clone past N, the same way the database queue does. Move spares into the pool. |
| **C3** | Decide whether to go further, based on C1/C2 evidence. Possibly never. |

## 7. Strongest objections

**"It becomes a god station: one bug blocks every Worker."**
- Each kind is a file.
- Pantry already isolates failures per lease: "One lease that cannot be served this pass costs only itself" (`pool.ts:397-401`).
- Clone mechanics never move unless C3 justifies it.

**"Tunnels aren't scarce, so leasing is ceremony."**
- The point is the holder and the release, not a cap.
- Today a tunnel has no owner, no close on archive, and no answer the Worker can read.

**"Clones are the Worker's identity, not something it borrows."**
- Largely true, which is why prepare and retention stay put.
- But a clone's *cost* (disk, services, count) is borrowed capacity on a shared box. Today nobody caps it.

**"The machine split makes 'one place' a lie."**
- It is one model with two instances, the same split Tend already applies to stations (`architecture.md:976-984`).
- The hop is today's mailbox, made idempotent.

**Real costs I concede:**
- Tunnels move from the existing Tunnels station to a Mac Pantry.
- The desired-set file is a new format.
- Two pages until the view merges them.
- C2's clone budget is a new refusal Workers will meet. By Brian's rules-in-code ruling, it should become needs-you rather than a hard stop.
