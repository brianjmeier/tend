# UPK-111 — Upkeep's pass, health run and actions stop when told, and no pass runs for 10 minutes

ID: UPK-111
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-184 (report 84). On alpha.153 Upkeep's loop pass ran 10 minutes and then ignored its stop, as did the station health run and an `actions.upkeep.landed` call. The daemon let each go after 1 s with `ForeignWorkUnjoinedError`, and the work kept running unobserved, on every reload and install switch. `examples/stations/brian/stations/upkeep/station.ts` read no stop signal anywhere: the pass ran its steps one after another, its commands got no signal, and a cancelled pass could keep writing `upkeep.json` over the next one.

## What

- The pass, the health run and every Upkeep action bind their call's `ctx.signal` with `activationScopeOf`, and race each step through `passSteps`: a stop ends the call at once, and a pass stopped between or during steps returns cleanly without drawing.
- Every command Upkeep runs (landing, install check, clone sizing) carries that signal, so a stop kills it. Starting an uplifter on the ladder, archiving a finished builder and settling clones check it first.
- `upkeep.json` and `fixes.json` refuse a write once the call that asked for it is stopped, so a stopped step writes nothing; the file stays as the last finished write left it.
- Each step is timed on the injected clock; a pass over 60 s logs one line naming its three slowest steps.
- The clone sweep, with its size scan, runs at most once every 10 minutes (`CLONE_SWEEP_EVERY_MS`).

Tests: `tend.station.test.ts` — a pass stopped while `du` waits ends within 100 ms, kills it and leaves `upkeep.json` unchanged; a pass or health run begun after its stop does nothing; a `landed` call stopped while it starts the next builder returns at once and records no half-started builder; a pass over a minute logs its slowest steps; the clone sweep runs at most once every ten minutes.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
