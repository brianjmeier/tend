# REL-12 — Decide whether Workers use Pantry, and turn it on

ID: REL-12
Status: needs-triage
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
