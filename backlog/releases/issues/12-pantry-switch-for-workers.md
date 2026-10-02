# REL-12 — Decide whether Workers use Pantry, and turn it on

ID: REL-12
Status: ready-for-human
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

Brian, 2026-10-02: "what do you mean pantry is off? Why? It didn't work?" Pantry works: on alpha.62 it is active on dev-brian and lists the 10 Supabase stacks it did not start, with Stop on the running one. What is off is Workers' `pantry` switch. The merge-night mirror left it at its shipped default because turning it on changes how every Worker behaves:

- Workers get the `database` / `releaseDatabase` tools and the `worker-databases` skill;
- a `supabase` shim on the Worker's PATH refuses `supabase start` and points at the `database` tool;
- `done` refuses a diff that carries a local `project_id`/port or a Pantry-written key.

## What

Brian decides whether his Workers use Pantry now. If yes: turn the switch on in the setup's Workers settings, mirror, reload Workers, and prove one lease end to end (a Worker on a Supabase repo asks for a database, Pantry shows it starting then ready with the Worker as holder, the `.env` carries the lease keys, archive releases it). If not yet: say what Pantry must do first.

## Ref

`examples/stations/brian/stations/pantry/README.md`, `backlog/pantry/design.md`, PR #466.

## Comments

- 2026-10-02 (agent): **Decision: the setup turns it on; the example default stays off.** Whether Workers lease databases is Brian's configuration, not core's (no personal config in core): `pantry` stays a plain `setting.switch` with the example `settings.json` carrying no value, and `brian-setup/tend/contexts/workers/settings.json` in ai-sharing now carries `"pantry": true`. Loaded through `workersSettingsOf` + `createWorkersStation`, that file gives the station `database`, `releaseDatabase` and the `worker-databases.md` skill. Nothing in the UI says "pantry is off": the phrase came from the merge-night report, and the settings form shows the switch under its own title, "Databases from the Pantry station".
- 2026-10-02 (agent): **The lease is proved in a test, with both sides real.** `examples/stations/brian/stations/workers/pantry-lease.test.ts` joins Workers' `database` call and Pantry's pool over Tend's requests, and fakes only Docker and the Supabase CLI. The test runs this sequence: the Worker asks, then Pantry starts `pantry-1`, then the lease `l-2` is recorded with holder `{ station: "workers", sessionId: "worker-a" }`, then Workers writes the eleven monorepo keys under `# tend pantry lease l-2` into the clone's `.env` and keeps the person's own line, then the archive's `release` drops the lease, marks the instance dirty and idle, and puts the `.env` back byte for byte.
- 2026-10-02 (agent): **Still owed: the live proof on dev-brian.** It needs Workers reloaded on the installed app so the new setting takes effect. Then a Worker on `get-theo-ai/monorepo` calls `database`, Pantry shows the instance starting and then ready with that Worker as holder, the clone's `.env` carries the lease, and archiving the Worker releases it.
