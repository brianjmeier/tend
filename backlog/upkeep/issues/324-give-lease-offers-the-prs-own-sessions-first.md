# UPK-324 — 'Give lease to…' offers the PR's own sessions first, labelled, and keeps the rest behind a search

ID: UPK-324
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-447 (report 263). On #4060's row Brian opened "Give lease to…" to hand the lease to tawny-stork, the Worker carrying #4060. The menu listed Pull Requests, about 30 sessions as truncated ids, then about 50 callsigns in no useful order, and ran off the window. `LeaseLine` in `examples/stations/brian/stations/prs/desk.tsx` passed the station's whole live-session list straight to the menu, and that list named rostered Workers by their slot, a raw id, beside the same sessions under their callsigns.

## What

- `leaseSessionsOf` (`lease-io.ts`) also answers `candidates`: the live sessions a lease may go to, each named by its callsign, else its title, else left out, with its refs and supervisor. Archived and stopped Workers are absent.
- `leaseTargetsOf` (`lease-targets.ts`) orders a PR's targets: askers ("asks: <why>"), sessions whose ref is the PR or its ticket ("works on #N"), their supervisor ("supervises it"), the PRs lead ("PRs lead"); deduplicated, the holder left out. Each row's lease carries them as `targets`; the draw's `leaseSessions` are the named candidates.
- The desk menu shows the targets, or "No session works on #N", then Pull Requests and "Other sessions…", a kit `Palette` searching the rest by callsign or title. The confirm dialog is unchanged.

Tests: `view.test.ts` (Give lease to… targets), `lease-io.test.ts` (the sessions a lease may be given to), `tend.view.test.tsx` (Give lease to… offers the PR's own sessions first…), `keeper.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
