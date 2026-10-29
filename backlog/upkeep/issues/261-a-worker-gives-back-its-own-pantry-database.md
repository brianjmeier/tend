# UPK-261 — A Worker gives back its own Pantry database: releaseDatabase no longer demands a holder

ID: UPK-261
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-369 (report 148). On dev-brian, frosty-finch (THE-6632) held its main Pantry database and called `actions.workers.releaseDatabase { lease: "main" }` as the guidance says. Validation refused it: "holder: must have required properties holder". With holder `""` the call passed validation but was refused with "Only itself or the person may release 's databases." So no Worker could release its own database through codemode, and Pantry's capacity (3 per Worker, and the shared cap) stayed held until something else reclaimed it. The releaseDatabase input in `workers/station.ts` declared `holder` without `optional: true`, though its description says to leave it out, and the shared `databaseInput` in `workers/database.ts` did the same for `lease` ("main (the default)") and `fresh`, so `database { needs }` alone was refused too. The handler treated a blank holder as a named one.

## What

- `releaseDatabase`'s `holder` and `databaseInput`'s `lease` and `fresh` are `optional: true`.
- A blank holder (empty or whitespace) is the caller's own, the same as one left out.
- A test through the published schema (`validateActionInput`) releases `{ lease: "main" }`, `{}`, a blank holder, and refuses by name a holder the caller does not supervise.
- A test walks every Workers and Pantry action input and fails when one whose description says to leave it out, omit it, that it is optional or the default is still required.

## Comments

- Landed in the commit that adds this ticket.
