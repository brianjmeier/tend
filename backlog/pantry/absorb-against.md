# Against: Pantry should not absorb tunnels or clones

Adversary's case, 2026-10-01. Read against `feat/pantry` (ff28a3ba9) in `.claude/worktrees/pantry`. Paths are under `examples/stations/brian/` unless they start with `docs/` or `backlog/`.

## The claim under attack

"Pantry becomes the one owner of everything a Worker borrows." The word *borrows* is carrying the argument. A database is borrowed: it comes from a pool, is shared by digest, and can be reset, reaped and rebuilt. A clone is not borrowed. It is the Worker's working state. A tunnel is not borrowed by a Worker at all. It is a path on the person's Mac that the person opens in a browser. Put all three under one owner and you get one station holding three lifecycles that have nothing in common, plus a failure mode the system does not have today.

## 1. Tunnels cannot live where Pantry lives

- **Machines.** Tunnels declares `machine: local(...)` (`stations/tunnels/tend.station.ts:40`) because "the tunnel script only runs on this Mac: it holds the IAP ssh -L processes whose local ends Brian opens in a browser" (`:13-14`). Pantry runs "on the machine Workers runs on — a request reaches only stations on the same daemon" (`stations/pantry/station.ts:21-23`; design §2, line 35).
- **The routing law.** Under the routing ADR, a station declared on a remote machine is hosted by that machine's daemon, and "a request never crosses the machine link" (`docs/adr/2026-09-23-station-request-routing.md`; `docs/architecture.md`, station requests). Pantry's whole protocol is requests (`lib/pantry-protocol.ts:1-6`), so it has to sit on the devbox daemon. Tunnels has to sit on the Mac.
- **What the existing workaround shows.** This gap is the reason `lib/tunnel-requests.ts` exists. It is an ssh-drained mailbox file that the Mac polls every 60 s (`:1-4`, `stations/tunnels/devbox-mailbox.ts:35-44`). The Worker "cannot read the outcome yourself" (`stations/workers/station.ts:87`).
- **What "absorb tunnels" really means.** It cannot mean one station. It means either a second Pantry on the Mac (design slice 3, line 65: "Pantry per machine (Mac)") still talking to the devbox through the same mailbox, or a Tend core feature for routing requests across daemons, which the ADR explicitly declines (`:35-40`). The first is the tunnels station renamed. The second is a core change made for one station's convenience.
- **The model does not fit.** A mailbox line is `open <port>` (`devbox-mailbox.ts:22`). It has no holder, no digest, nothing to share and nothing to reap. Pantry's types do not fit it: `LeaseAsk` is `{ kind: "supabase", source, mode, holder }` (`pantry-protocol.ts:21`), and its decoder refuses anything else (`:54-56`). A tunnel's owner is the viewer, not a Worker. Two Workers asking for `:3000` want the same tunnel. Archiving one of them must not close it.

**Concession.** One real link exists. A leased database (API on `55000+100n`, design §9) or a Worker's dev server is only useful to Brian if a tunnel reaches it. That calls for a *call*, not an owner. Pantry runs on the devbox, so it can append to the same mailbox through the existing `requestTunnel` (`tunnel-requests.ts:42-54`) when a lease says it wants Studio. That takes zero stations merged and zero core change.

## 2. Clones are identity, not inventory

- **Brian's 2026-09-30 ruling.** "The clone belongs to the session record": archive keeps it when it holds unrecoverable work, Restore brings the agent back onto it, and Delete removes both. That ruling took three concepts and made them one. Moving the clone into Pantry splits them again: the session record in Workers (or PRs after a move), the clone in Pantry, and the work in between.
- **Pantry's own design already refused this.** Decision 2 (design line 70) and §2 (line 31) both have the *clone's owner* write the `.env`, "held by the clone's owner, not by the Worker's model." Pantry never touches a checkout, and §6 (line 58) relies on that: "Pantry instances bind nothing in a clone, so the two never fight." Absorbing clones reverses the design's founding seam one day after it was decided.
- **The release model is wrong for clones.**
  - Pantry is allowed to be lossy. Workers' archive hook releases databases with `quietly(...)`, and "renewal is the backstop if this is missed" (`stations/workers/station.ts:484-485`). Leases left unrenewed for 30 min are reaped (`stations/pantry/pool.ts:80`), and idle isolated instances lose their data (§9).
  - That is correct for a pool you can rebuild. Applied to a clone holding unpushed commits, it destroys work.
  - Today, clone removal is synchronous and refusable inside the archive commit. Remove "is the only place a Worker's managed clone is reclaimed, and its refusal is what keeps a Worker visible when cleanup cannot finish" (`:471-475`). `lib/clone-disposal.ts:10-15` queues an intent, removes the clone, proves it is gone, then forgets the intent.
  - Over a request, the hook would open, wait for Pantry's next 10 s tick (`station.ts:51`), and then poll for the settle. If Pantry is failing to load, "its requests stay pending" (`docs/architecture.md`, station requests). The archive either hangs or commits without proof.
- **Sessions move, and clones go with them.** Babysit moves a Worker session to PRs (`stations/workers/station.ts:411`, `stations/prs/station.ts:108`). That move is legal only between stations on the same machine and terminal (`docs/architecture.md`, session ownership), and the clone rides along through the roster's `heldElsewhere` (`lib/clone-retention.ts:24`). With a third owner, every move becomes a three-party handoff with no transaction across it.

## 3. Latency on the path that was just made fast

- **Today's New worker path.** `prepare` claims a pre-warmed spare in-process (`lib/managed-workspaces.ts:184`), warms the next one (`:194`), and returns. That is what made New worker instant (`lib/worker-launch.ts:181`).
- **Through Pantry.** The same step becomes request open → Pantry's next 10 s loop → settle → Workers polls. That adds about 5 s on average and up to 10 s in the worst case before anything happens, on every New worker, every Restore and every draft.
- **Cold clones.** A cold clone can take up to 20 min (`lib/workspace-checkout.ts:30`). It would run inside the station that is meant to answer database leases within one tick (design §9).

## 4. Blast radius

Today a broken Pantry costs databases. Workers still launch, restore and archive, and tunnels still open. After absorption, one bad Pantry reload, one load failure, or one 10-minute `maxWaitMs` queue (`pool.ts:81`) blocks Worker launch, archive proof, tunnels and databases together, and it does so on both machines if tunnels move in. Pantry is less than a day old, its slice-1 PR (#466) is still open, and its loop already runs `supabase start` and `db reset`. That is the riskiest station to put in front of the most-used verb.

## 5. The duplication that is real, and why a shared lib is the answer

I looked for duplicated code. There is one honest case:

- `lib/clone-services.ts:11,33-44` and `stations/pantry/kinds/supabase.ts:17,144-184` both list Docker containers by `com.supabase.cli.project` and stop or remove them.
- Pantry's stray report and Workers' archive teardown each carry their own `docker ps` / `inspect` / label parsing.

That justifies a shared `lib/docker-projects.ts` (list by label, inspect mounts, stop/rm a project) that both import. It does not justify a shared station. Station-level duplication is close to none:

- Spares are a pool of one per root (`managed-workspaces.ts:166`, `trimSpares(…, 1)`), not a leasing system.
- Tunnels have no pool at all.

## 6. The law

The current architecture permits the merge; it is all trusted station code. But requests are the seam between stations, and they are same-daemon only. Routing them across daemons "would need an authenticated forwarding path, a remote owner for the queue and an answer to where the request is durable" (ADR :35-38). "Absorb tunnels" quietly signs up for all three.

## The narrower alternative

1. **Pantry stays pooled, containerised services only.** That covers databases now and fake-gcs next (design §5): anything with a digest, sharing, reset and reap. Pantry has earned this scope; leave it at that.
2. **Clones stay with Workers.** Archive, Restore, Delete, spares and moves keep their synchronous, refusable path. Workers keeps applying `configure` to its own clone, as decision 2 already says.
3. **Tunnels stay on the Mac,** with one improvement Pantry's design taught us:
   - Add an optional holder to the mailbox line (`open <port> <session>`) so Workers' remove hook can mail `close` lines for its sessions' ports.
   - Pantry can mail an `open` for a lease's Studio through the existing `requestTunnel`.
4. **Add `lib/docker-projects.ts`,** shared by Pantry's strays and `clone-services`.
5. **"One owner" becomes "one view".** If Brian wants one place to see what a Worker holds, the Worker card or a small dashboard shows three things:
   - Pantry's leases, which already carry the holder.
   - Tunnels' list, which, once the holder is added, can say whose tunnel it is.
   - Workers' clone row, which already shows size and why it is kept.

   This is reading, not owning. Each owner keeps its machine and its failure domain.

## What would change my mind

- **Clones.** Someone shows that clones are actually a pool: that two sessions routinely share a clone, or that spares need cross-repository budgeting that Workers and PRs both fight over. Even then I would want archive's proof-before-forget kept synchronous, which means Pantry would have to give up its quiet, backstop-based release for clones.
- **Tunnels.**
  - Tend gains durable, authenticated cross-daemon requests for its own reasons (an ADR, not a Pantry convenience). Then a Mac-side Pantry kind is just another kind, and the mailbox goes away.
  - Or Brian decides tunnels should belong to the session rather than the viewer: closed when a Worker is archived and counted against a budget. That would make tunnels lease-shaped, but only alongside that ADR.
- **Both.** The measured cost of three owners (launch failures, orphaned tunnels, stray clones) exceeds the cost of a 10 s request hop plus a new single point of failure. Nobody has measured it. Today's incident was databases, and Pantry already fixes it.
