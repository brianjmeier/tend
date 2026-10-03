# Pantry — a station that keeps the databases Workers eat from

Status: design, 2026-10-01; Brian's decisions recorded in §8 the same day; slice 1 builds §9. Read against `origin/main` @ f20803b56 and the devbox. Name decided by Brian: **Pantry** (station id `pantry`).

## 0. What happened, checked

- dev-brian: 31 GB, 8 cores, Supabase CLI 2.105.0. A full stack is 12 containers; measured today ~1.5 GB, of which `analytics` (logflare) is 500 MiB and `studio` 200 MiB.
- 121 containers on disk, **all with restart policy `no`** (`docker inspect`), so Docker did not revive them on reboot; whoever ran `bun run db:start` again did. Pantry must still never start anything at boot.
- The stacks were keyed by `project_id`: `claudecover`, `stackcover`, `the5322phv`, `the5324fix`, `the-5529-canvas`. Most are Brian's own worktrees/experiments. Of 30 Workers clones under `~/.local/state/tend/workers/workspaces/*/checkout`, 29 keep `project_id = "monorepo"` — so Workers that ran `supabase start` silently **shared one accidental stack** across branches — and one (`56adac60…`) has `M supabase/config.toml` with `project_id = "the5324fix"`: the tracked-config pollution, already happening.
- What the monorepo actually reads (`~/dev/monorepo`): apps read the root `.env` (gitignored, `.gitignore:32-33`), filled by `scripts/setup-local-env.ts` from `supabase status --output json` with five keys: `SUPABASE_DB_URL`, `SUPABASE_DB_MIGRATION_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (`.env.example:8-21`). `db:migrate`/`db:seed`/tests go through those URLs. `supabase/config.toml` (ports 54321/54322/54323/54324, `project_id`) is read **only by the `supabase` CLI** — which Workers will stop running. So no tracked file ever needs editing.

## 1. The model

**Pantry owns a pool of service instances; Workers hold leases on them.**

- **Instance** = one Supabase stack Pantry started from its own workdir `~/.local/state/tend/pantry/instances/<id>/supabase/`: a copy of the requesting clone's `supabase/` directory with `project_id = "pantry-<id>"` and a port block (`55<nn>21..24`) rewritten. Started with `supabase start --workdir … -x <excluded services>` (default exclusions: studio, pg-meta, inbucket, logflare, vector, imgproxy; a setting). Every instance is `restart=no` and Pantry starts nothing on boot.
- **Digest** = sha256 over `supabase/config.toml` (minus `project_id` and `port =` lines), `supabase/migrations/**`, the seed files `[db.seed].sql_paths` name, and `supabase/functions/**` if present. Two clones on different branches with different migrations get different digests and never share; two Workers on the same schema share.
- **Lease** = `{ id, instance, mode: "shared" | "isolated", holder: { station: "workers", slot, sessionId }, grantedAt, renewedAt }`. Shared leases pile onto the one instance with that digest; an isolated lease gets a fresh instance that is never reused and dies with the lease. The skill tells a Worker to ask for `isolated` when it writes migrations, resets, truncates, or loads bulk data; otherwise the data "only has to exist".
- **Lifecycle**: request → reuse by digest or spawn → settle with connect info → Workers writes the clone's `.env` → use → release by (a) the Worker's explicit `releaseDatabase`, (b) Workers' `sessionLifecycle.remove` on archive/delete, (c) a lease not renewed for 30 min (backstop). An instance with no leases is stopped after `idleGrace` (30 min, shared) or at once (isolated); its volumes go after 24 h (shared) or at once (isolated).
- **Budget**: `maxInstances` (3 ≈ 3.5 GB with exclusions) and `maxQueued`. A request over the cap stays pending in order; the Worker's tool call waits (polling, like `lib/github-requests.ts:109-123`) and its card wears a chip "waiting for a database (2nd)"; past `maxWait` Pantry refuses with a one-line reason the Worker reads. Shared data is reset (`supabase db reset` on the instance) only when no lease holds it and grace passed.

## 2. Double dispatch in Tend primitives

Trusted station code cannot call another station's action (the catalogue has no such verb; `packages/tend/src/catalogue.ts`), and a session serves no actions of its own. The two inter-station channels are **requests** (station ↔ station, ADR 2026-09-23) and **mail** (to a session). So the callback is the settle, and the clone's owner applies it:

| Step | Who | Primitive |
| --- | --- | --- |
| Worker asks | Worker agent | `actions.workers.database { mode?: "shared"\|"isolated" }` — Workers action, `access: "all"` (decision 8); in `WORKERS_ACTIONS` and `PUBLISHED_WORKERS_ACTIONS` in `lib/worker-capabilities.ts` (plus `releaseDatabase`), so PRs lanes hold it like `delegate`. |
| Workers asks Pantry | Workers trusted code | digest the clone's `supabase/` (runner on dev-brian), `tend.requests.open({ to: pantry, kind: "lease", input: { kind: "supabase", digest, source: <clone supabase path>, mode, holder } })`; poll `requests.list({id})` as `github-requests.ts` does. |
| Pantry serves | Pantry loop (`ctx.requests`) | reuse or `supabase start`; `requests.settle({ result: { lease, connect: { dbUrl, apiUrl, anonKey, serviceRoleKey, studioUrl? } } })` or a refusal. |
| Workers configures the clone | Workers trusted code | writes the five keys into `<checkout>/.env` (merge, keep other keys) with a `# tend pantry lease <id>` line; returns the URLs to the Worker. This is Brian's "tool on the Worker that changes only the DB config" — held by the clone's owner, not by the Worker's model. |
| Release | Workers | `requests.open({ to: pantry, kind: "release", input: { lease } })` from `releaseDatabase` and from `sessionLifecycle.remove` in `stations/workers/station.ts:421` (same hook that stops clone services since #448). |
| Backstop | Workers loop | every 10 min one `renew` request listing live lease ids; Pantry reaps unrenewed leases after 30 min. Needed because an archived session keeps its requests (ADR §6) and a hook can be missed across a restart. |

Grants needed: none beyond today's Worker profile. Core changes: **none**. (A `sessions.list` read for station code would let Pantry check a holder itself, but renew does the job; defer.) Pantry runs on the same machine as Workers (`ssh` dev-brian) through `createManagedCommandRunner`; later one Pantry per machine.

Request kinds Pantry reads: `lease`, `release`, `renew`; anything else is refused through `refuseUnread` (`lib/request-pass.ts`).

## 3. Config without polluting commits

- Prefer gitignored `.env` (above). Never touch `supabase/config.toml`; the CLI runs only from Pantry's workdir.
- Guard anyway, in two places: (1) Workers `done` (`lib/worker-delegation.ts`) refuses with "`supabase/config.toml` carries a local `project_id`/port change; revert it" when `git diff <base>` touches `project_id =` or a `port =` line; (2) PRs' self-review lane (`stations/prs/lanes.ts`, the draft-of-mine path) **holds** on the same rule — an `if` that gates a merge, allowed by Brian's rules-in-code ruling. Legit `config.toml` changes (auth, storage sections) pass.
- The skill (`stations/workers/pantry-guidance.ts`, in `WORKER_SKILLS` at `worker-program.ts:13`): "Call `database` before running the app, tests or migrations; ask `isolated` for migrations, resets, truncation or bulk data; never run `supabase start/stop/status/db reset` or `bun run db:start`; `.env` is yours and ignored; do not edit `supabase/config.toml` ports or `project_id`; release when done or just open your PR."

## 4. Keeping Workers off `supabase start`

- Skill alone: cheapest; a model under pressure will still run `bun run db:start`.
- **Shim** (lean): Workers prepends `~/.local/state/tend/workers/bin` to the program `env.PATH` at launch (`AgentProgram.env`, `packages/tend/src/agents.ts`); `supabase` there refuses `start|stop|status|db reset` with one sentence ("Tend's Pantry keeps databases: call the `database` tool") and execs the real CLI for everything else (`migration new`, `gen types`, `db diff` against `SUPABASE_DB_URL`). `bun run db:start` inherits PATH, so it hits the shim. Deterministic, unblocks the Worker itself (needs no person). Cost: verify PATH reaches every program under zellij (pi/opencode pass env today, `agents.ts:161,526`).
- Docker-level denial: not worth it; Workers legitimately run compose stacks.

## 5. Generalisation, not built yet

One file per kind, `stations/pantry/kinds/<kind>.ts`, implementing `{ kind, digest(source), spawn(instance), health(instance), connect(instance), teardown(instance, keepData) }`. The client side (`configure`) stays in Workers as "write these env keys into `.env`", so a kind is only a server-side object. First kind: `supabase`. Obvious second: `fake-gcs` (`docker-compose.fake-gcs.yml` in the monorepo; today's strays include `checkout-fake-gcs-1`).

## 6. Migration from today

- Pantry's first loop lists `supabase_*`/compose containers it did not start and shows them on its page as **strays** with a Stop press (user action). Default: report, not kill — Brian's own worktrees run stacks too (`~/dev/monorepo/.claude/worktrees/*`).
- #448 `lib/clone-services.ts` stays: it tears down whatever a Worker started that bind-mounts its clone (compose stacks, old habits). Pantry instances bind nothing in a clone, so the two never fight.
- Workers stop: `supabase start`, `db:start`, editing `config.toml`. The `56adac60…` clone reverts its `project_id` edit.

## 7. Slices

**Slice 1 (would have prevented today):** Pantry station (loop; `lease`/`release`/`renew`; digest; `supabase start --workdir -x …` with Docker restart policy `no`; cap 15 with a queue, a Worker-card chip and a refusal past `maxWait`; idle reap with grace; data reset of idle shared instances between lease generations; a page listing instances, leases, the queue and strays with a Stop press); Workers `database`/`releaseDatabase` + the `configure` request served by a per-repository adapter (the monorepo first) + release in the remove hook + the renew backstop; the `supabase` PATH shim and the skill; the `config.toml`/adapter-keys gate in `done`. Isolated mode is included (it is "do not reuse").
**Slice 2:** memory budget from `docker stats`; Studio on demand per lease; release from PRs' own remove hook (today PRs sessions fall to the renew backstop); a Worker-visible queue position from Pantry itself rather than Workers' count of its own pending asks.
**Slice 3:** second kind (`fake-gcs`), Pantry per machine (Mac).

## 8. Brian's decisions (2026-10-01)

1. **Cap** — at most **15** instances on the devbox; studio, pg-meta, inbucket, logflare (analytics), vector and imgproxy stay excluded by default.
2. **Callback** — Pantry calls a tool Workers expose: every Worker has the same interface (`configureDatabase` with the connect info), the implementation differs per repository. Station code cannot invoke another station's action, so the call is Pantry opening a **`configure` request** to Workers; Workers resolves the Worker's repository adapter, applies it in that clone and settles the request (or refuses with a one-line reason). A new repository is one adapter file. No Tend core feature for cross-station action calls — this request is the seam if one is wanted later.
3. **Shim** — `supabase start|stop|status|db reset` refused by a PATH shim in every Worker program; everything else execs the real CLI.
4. **Gate** — Workers `done` only (a small helper `done` calls), refusing a diff that touches `project_id =`/port lines of `supabase/config.toml` or the adapter-written keys of a tracked file. **No PRs hold.** A PRs session that needs a database leases its own through the same tool.
5. **Strays** — reported with a Stop press; never stopped automatically.
6. **Shared data drift** — reset idle shared instances between lease generations.
7. **Digest scope** — migrations + seed + functions (+ `config.toml` minus `project_id` and ports).
8. **Reviewers** — PRs sessions use the same `database` tool: the Workers action is published (`access: "all"`) and granted to every station's lanes like `delegate`.

## 9. Slice 1 as built

- **Protocol** (`lib/pantry-protocol.ts`): Workers → Pantry `lease { kind: "supabase", source, mode, holder }`, `release { holder | lease }`, `renew { holders }`; Pantry → Workers `configure { lease, holder, connect }`. Pantry computes the digest itself from `source` (same machine); Workers sends no digest.
- **One lease per holder and mode.** Asking again with the same digest answers the lease that stands (and re-applies the config); a different digest releases the old lease first. The lease request's id is `lease-<mode>-<session>`, so a Worker that asks again while queued keeps its place.
- **The wait.** `database` waits on its lease up to 8 minutes; meanwhile it serves its own `configure` at once (the same function Workers' loop serves the rest with), so a ready instance answers in one Pantry tick. Past the wait it answers "still waiting" and the request stays queued; a later settle is mailed to the Worker by Workers' loop.
- **Ports.** Instance slot *n* (0–14) takes the block `55000 + 100·n`; every `port = P` line becomes `block + P mod 100`.
- **Generations.** A shared instance whose last lease left is *dirty*; the next lease runs `supabase db reset` before it is granted. An idle shared instance is stopped after 30 min (volumes kept) and its data dropped after 24 h; an isolated one goes, data and workdir, the moment its lease does.
- **The monorepo adapter** writes the keys `scripts/setup-local-env.ts` derives today (it is nine now, not five: `DB_SSL`, `SUPABASE_PROJECT_REF`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `SUPABASE_DB_MIGRATION_URL`, `SUPABASE_DB_APP_URL`, `SUPABASE_APP_USER_PASSWORD`) plus the two `NEXT_PUBLIC_*` keys `.env.example` and the seed code still read, into the gitignored root `.env`, overwriting those keys and keeping every other line.
- **Putting a clone back.** The first time Pantry configures a clone, Workers records that clone's baseline in its private state (`database-writes.json`, keyed by the clone's canonical path, since a clone moves from Workers to PRs with its session): each adapter key's original lines or their absence, and whether `.env` existed. It records this before the first `.env` write, and a later lease never replaces it. Each configure also records the recognized current on-disk Pantry line and its intended next line per key, so distinct failed or interrupted re-leases retain recognition of what is actually in the file without accumulating attempted values. Ending any lease restores the baseline: a release, an archive, a holder that no longer stands, or a lease Pantry did not renew. A key someone edited since Pantry's last write is left alone. Workers is the record's only writer. Configure, end, restore and drop share one record-owner queue, including PRs' read-only restore before clone cleanup; each protected transition reads the latest record. Each configure mints a unique opaque configuration token inside that queue, and a sweep acts only on the token it observed, even when a lease is reapplied at the same clock instant. Legacy records decode with a null token until configured again; `configuredAt` remains renewal chronology, not configuration identity. PRs' archive and retire path only reads it, to put a lane's `.env` back before its clone cleanup decides. Every Workers loop pass checks each recorded clone. An unreadable roster pauses holder-based cleanup and renewal rather than treating its holders as gone. A renewal answer stays until its end state or restore outcome is durable, so a failed save is retried on the next pass. A clone carrying Pantry's marker whose lease is over is restored and its record dropped. A clone that no longer exists is dropped. A restore that fails is retried next pass; after three persisted failures in a row, one shared derivation supplies the needs-you chip to the holder's own card owner in Workers or PRs, surviving activation replacement and clearing after recovery.
- **The shim** is written to `~/.local/state/tend/workers/bin/supabase`; every program Workers launches gets that directory first on its PATH through `TEND_PATH_FRONT`, which the dev-shell launchers (`lib/shell-agent.ts`) put back in front after `nix develop` rewrites PATH (the flake ships its own `supabase-cli`).
