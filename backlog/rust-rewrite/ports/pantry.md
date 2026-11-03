# Port: Pantry and Tunnels into Gardens

Design only. `B/` is `examples/stations/brian/`. Known-issues groups are cited
as KI-n.

## Today

**Pantry** (`B/stations/pantry/station.ts:89`) is a station on the devbox. It
runs a pass every 10 s and holds a pool of Supabase stacks (`pool.ts`). The
stacks are keyed by schema digest and CLI version. Each one starts from a
golden volume, never from replaying migrations.

- **How an agent asks.** A Worker calls Workers' `database` tool
  (`B/stations/workers/station.ts:444`). Workers opens a `lease` request to
  Pantry (`B/lib/pantry-protocol.ts:22`), which says:
  - `needs`: db, auth or full;
  - `mode`: shared or isolated. Code derives it from whether the checkout
    touches the schema (`workers/station.ts:404`);
  - `slot`: main plus up to 3 named leases;
  - `fresh`;
  - `holder`.

  The call answers within 45 s (`workers/database.ts:91`). After that the
  result arrives by mail, and the ask carries a progress note (KI-11).
- **Writing `.env`.** Pantry sends a `configure` request back to Workers. The
  clone's owner writes `.env` (`lease-policy.ts:122`). A `shared` lease on a
  checkout that cannot share is moved into its own clone first, and its
  uncommitted work is carried along (`workers/database.ts:313`).
- **Who decides.** Rules tables decide schema, placement, disk, room and
  readiness (`lease-policy.ts:8–162`). Each refusal names the source as broken
  or names Pantry's own trouble (`pantry-protocol.ts:42`).
- **Lease life.** Workers renews every 10 min with `holders`, `paused` and
  `names` (`workers/database.ts:92,461`). The timers are in `pool.ts:97`:

  | Event | What Pantry does |
  |---|---|
  | No renew for 30 min | The lease goes. |
  | Exited holder | Paused after Workers' 30-min grace (`database.ts:93`). The database stops and keeps its data. |
  | Paused for a day | Released, and the database is dropped. The **Keep** press stops this clock. |
  | Idle shared database | Stops after 30 min. Its data goes after a day. |
  | Failed database | Cleaned after 30 min. |
  | `done` or session removal | Released at once (`workers/station.ts:822,838`). |
  | `done` with drift | Refused if the diff carries a Pantry port or key (`station.ts:836`). |

  A PATH shim refuses `supabase start|stop|status` (`workers/supabase-shim.ts:7`).
- **Setup carry.** Pantry declares `carries: [{ from: setupRoot, slot: "setup",
  requestsTo: workers }]` (`pantry/settings.ts:21`). This is how Brian's setup
  tree reaches the devbox. Pantry is only the carrier because it happens to be a
  devbox station.

**Tunnels** (`B/stations/tunnels/tend.station.ts:52`) runs only on the Mac. It
wraps the `tunnel` script: one `ssh -L` per port through IAP. Brian has
`open`, `close` and `list`. A devbox Worker cannot reach a Mac action, so
`requestTunnel` appends `open <port>` to a mailbox file on the devbox
(`B/lib/tunnel-requests.ts:24`). The Mac loop drains that file over ssh every
60 s (`controller.ts:58`). The Worker never learns the outcome. A tunnel has no
owner and stays up until someone closes it.

## 1. Where they live — decided by the model: code Tendies in Home, with tools any scarf picks

**Are they scarves? Not agent ones.** Pantry and Tunnels judge nothing. Every
decision they make is already a rules table or a timer (`lease-policy.ts:8–162`,
`pool.ts:97`), and no agent runs inside either one today. In the model (README
"The model") each is a **code Tendy in Home** wearing a code-only scarf of its
rules. Their tools are picked by each scarf that needs them; a garden picks its own scarves.
Each part sorts as follows:

| Part | Who wears it, where | Why |
|---|---|---|
| Lease rules: placement, needs, disk floor, running cap, memory, generations, timers | **Pantry code Tendy**, Home (runs on the devbox) | Pure rules: an `if` decides every step. |
| Golden volumes, preflight, failure cleanup, stray listing | **Pantry code Tendy** | Mechanical lifecycle of resources Pantry owns. |
| Port forwards, Brian's open/close/list | **Tunnels code Tendy**, Home (runs on the Mac) | A script wrapper with no judgment. |
| `database` / `releaseDatabase` / `tunnel` / `closeTunnel` | **Tools** in the shared library, on the scarves that pick them | The agent decides *when* it needs a database or port; the code Tendy decides everything else. A call from a garden crosses into Home. The agent holds the lease. |
| Writing `.env` into a checkout | The `database` tool's answer, written in the **caller's own checkout** | The agent owns its checkout. The tool runs as the caller's call; Pantry never writes there itself. |
| The `supabase` shim and the `done` drift refusal | **Rules on those scarves**, holding the wearer | A refusal in code: "done is refused while the diff carries a Pantry port or key". |
| Session-end and session-state feed, cross-machine tool routing, which machine a Tendy runs on, carried setup | **Tend** | Generic to every Tendy; nothing in it is Pantry-specific. |
| The Databases and Tunnels pages, and their presses | **The code Tendies' logs and buttons**, also opened from Settings › Machines | Brian's view and controls; not tied to any garden. |
| A garden's plan board | Nothing here | Pantry has no tickets or steps; no garden's rules need to know about it. |

The one judgment in this area is diagnosing why a source fails to start (a
broken migration or seed). It stays with the agent Tendy that holds the lease,
in whatever scarf it already wears, because it has the refusal text. No
"database" agent scarf is needed.

| Option | Verdict |
|---|---|
| A resource each garden owns | No. Sharing is keyed by schema digest, and the running cap, memory and disk floor belong to the machine. Per-garden pools would duplicate goldens and stacks for two gardens on one repository. |
| Their own garden | No. A garden is an area of work with a plan board. Pantry has no tickets and no steps, so it would be a fake garden that clutters Home. |
| Code Tendies in Home, with tools on the scarves that pick them and the lease on the agent | **Yes (the model).** |

A lease is held by a session. Pantry knows sessions, never gardens. Which
machine each code Tendy runs on is a setting: Pantry on the devbox, Tunnels on
the Mac.

## 2. How an agent gets a database — code decides every step

```
 agent (any scarf, any garden)              Pantry (code Tendy in Home, devbox)
 ───────────────────────────────            ────────────────────────────────
 database{needs, lease?, fresh?} ─────────▶ preflight → golden → place → start
   ◀── receipt <45 s ("waiting for disk")      │  (cap · memory · disk floor)
   ◀── mail: ready, .env written  ◀── configure → workspace owner writes .env
 works … stalls 15 min                       nothing changes (stall ≠ gone)
 rests / program exits ──session state──▶   paused after 30 min: stop, keep data
   paused > 1 day (no Keep) ─────────▶       release + drop
 done / archived / deleted ──session end──▶ release now; isolated dropped,
 garden deleted = its sessions end ───────▶   shared reset when last holder leaves
```

- **Agent ends** (`done`, archive or delete): the session-end event releases
  every lease at once. An isolated database is dropped. A shared one gets a
  fresh generation when its last holder leaves. The `done` drift refusal stays.
- **Garden deleted:** this is not a Pantry concept. Deleting a garden ends its
  sessions, and each end releases as above. Nothing walks gardens.
- **Agent stalls:** nothing changes. A stalled agent is still working, so
  stalls stay with the Home Tendy. Only *resting or exited* counts as paused.
- **Renew dies.** Pantry subscribes to session state (working / resting since /
  ended) from the daemon. It no longer trusts a 10-min renew from one station.
  This follows KI-23's Rust note.

## 3. What Brian sees

- **Home:** Pantry and Tunnels always sit in Home's card on the board, one
  line of state each (Brian 2026-10-28). Code Tendies are not counted among
  agents. When something is wrong, the row turns stalled, with its word: "1 database failed", "disk low" or "devbox
  unreachable". Pantry never raises an ask. The agent receives every refusal.
- **A garden:** the agent card carries a chip while it waits ("waiting for
  disk") and the address once it is ready ("db main · auth · shared"). The
  agent header lists its leases and tunnels (`localhost:3000`) with a
  **Release** press. The holder's garden is derived for display only.
- **The code Tendies' pages** (their logs and buttons, also under Settings ›
  Machines):
  - **Devbox** has three sections:
    - **Databases.** One row per database: schema, need, holders (agent name ·
      garden · working or paused), disk, `host:port`, and the Keep and Release
      presses.
    - **Schemas.** One row per golden.
    - **Not Pantry's.** Stray stacks, each with a **Stop** press.

    It also shows the free disk, the memory asked and the carried setup's state.
  - **This Mac** has a **Tunnels** section: port, holder (an agent or "you"),
    and Open and Close presses.

  The phone shows the same sections as grouped rows, one tap deep.

## 4. What gets simpler, and what must not be lost

**Proposed drops.** Each one needs Brian's yes.

1. The renew protocol (`renew`, the `holders`/`paused`/`names` lists, the
   30-min lease TTL) and Workers' grace clock. The daemon's session state
   replaces them.
2. The tunnel mailbox file, its ssh drain and the 10-min back-off. The
   devbox's agent calls `tunnel` directly and reads the outcome.
3. Pantry's `machine`, `setupRoot` and `carryRequestsTo` settings. Which
   machine the Pantry Tendy runs on is a Tend setting. Setup carry moves to the devbox machine's config, where
   conflicts go to the Home Tendy, not to Workers.
4. Legacy readers:
   - a pool record from before goldens;
   - the sweep of instance folders from before the record;
   - `inbucket` for a Supabase CLI older than 2.17, which would become a floor
     of ≥ 2.17.
5. Gating the tools behind Workers' `pantry` and `tunnels` switches. A garden
   picks those tools or does not.

**Must keep.** These invariants cover all of KI-23:
- the three needs and their memory, and "never a weaker database";
- golden volumes keyed by digest and CLI version;
- the duplicate-migration preflight;
- telling the source's trouble apart from Pantry's;
- the order of the disk floor and what it may free; it never removes what
  Pantry did not make;
- the running cap and the memory ask;
- generations;
- crash-safe `preparing` and `removing` records;
- failed-database cleanup;
- port blocks that are probed and skipped;
- 3 named leases and `fresh`;
- one checkout's `.env` serving many holders;
- an isolated move that carries uncommitted work;
- strays never stopped automatically;
- the supabase PATH shim and the `done` drift refusal;
- a receipt within the tool timeout with mail afterwards (KI-11), and progress
  notes on the ask;
- structural cancellation (KI-7);
- Brian's own open, close and list for tunnels.

## 5. What the daemon and wire need

1. **Code Tendies placed on a machine.** Tend runs a Home code Tendy on a
   chosen machine. Its page (log and buttons) renders with `stations.press` and
   health.
2. **Home shared-scarf tools in every garden that picks them.** A session's
   call routes to the code Tendy's machine whatever machine hosts the session. Today action routing
   is Mac → devbox only. The routing must survive a reconnect without double
   effects: the call needs an idempotent request id (KI-6).
3. **Session lifecycle subscription for code Tendies:** `working`,
   `resting{since}`, `ended{why}`, the scarf and the garden. This replaces
   renew and gives KI-23 its "subscribe, don't poll".
4. **A workspace-owner seam for `configure`.** Pantry asks whoever owns the
   session's checkout to write `.env` and to make it the session's own clone.
   Today that owner is the Workers station. In gardens the tool writes in the
   caller's own checkout.
5. **Carried trees on a machine.** A machine declares a carried tree instead
   of a station.
6. **An action deadline enforced by the runtime** (KI-11). The ask carries
   progress through the existing `requests.progress`.
7. **A stalled state per code Tendy** for real trouble only, keyed so that it
   folds (KI-10).

## 6. Decisions for Brian

**Brian 2026-10-28: every decision still open below is decided as recommended.**

| # | Question | Recommendation |
|---|---|---|
| P1 | Where Pantry and Tunnels live | **Decided by the model (Brian 2026-10-28):** code Tendies in Home, with tools on the scarves that pick them (§1) |
| P2 | Which scarves pick the database tools | Every agent scarf, so every agent in every garden. Code refuses where the checkout has no `supabase/`. A Scout may need a read-only look too. |
| P3 | How long an agent's tunnel lives | Held by the agent that opened it and closed when that agent ends. Brian's own tunnels stay until he closes them. |
| P4 | Does a stalled agent keep its database? | Yes. A stall is the Home Tendy's business. Only resting or ended changes a lease. |
| P5 | The paused clock | Keep a day plus the Keep press, unchanged |
| P6 | Setup carry | Move it to the devbox machine's config. Conflicts go to the Home Tendy. |
| P7 | Legacy drops (§4 items 4–5) | Drop them. Start the ported pool with a fresh record and a CLI floor of ≥ 2.17. |
| P8 | Does Pantry ever ask Brian? | **Decided (Brian 2026-10-28):** never. Agents get refusals; Brian sees Pantry's row in Home's card and its page. Stray stacks stay a press, not an ask. |
