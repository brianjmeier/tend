# UPK-93 — Upkeep frees a builder's clone when its report is finished, and sweeps the clones it left behind

ID: UPK-93
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-155 (report 64). On 2026-10-26 the Mac's data volume had 2.5 GiB free. `~/.local/state/tend/upkeep-workers/workspaces` held 262 GB in 158 clones of about 1.8 GB each. 124 belonged to builders that had exited without being archived, with R-ids that landed long ago (back to R-4 on 10-10). 31 matched no live session. Brian archived builders by hand every day to make room.

Upkeep starts each builder with `workspace: { mode: "isolated", repository }` (stations/upkeep/station.ts), and nothing in Upkeep ever gave a clone back. Clone disposal (lib/worker-lifecycle.ts → lib/clone-disposal.ts) runs only from `reconcileCleanup`. Upkeep never called it, so even an archived builder's clone stayed: the live roster had one archived entry whose clone was still queued for removal.

## What

In `examples/stations/brian`:
- `stations/upkeep/clones.ts` (new): Upkeep's clone sweep, run on every 60-second pass, starting with the first pass after a start or reload.
  - **Finished cases.** A case is finished when it is closed (`done`, `dismissed` or `joined`). `done` means landed with size `reload`, or landed with size `install` and installed. Each finished case whose builder is still on the board and not working gets its builder archived. That runs the existing remove lifecycle, and the disposal keeps dirty files, local commits outside origin, ignored local files and the rest. Builders of finished cases from before this change are archived on the first pass.
  - **Holds and reopenings.** Held cases, rewritten specs and cases still building are never touched. A reopened case starts with no builder, so its next builder gets a fresh clone.
  - **Bare slots.** A listed slot that no Upkeep record or peer record holds or points into is removed through `ManagedWorkspaces.remove`, with the same safety checks. A kept bare slot is remembered with its reason.
  - **Sizes.** Every clone about to leave (finished builder, archived or departed record, record whose session is gone, bare slot) is measured with `du -sk` first, 8 at a time, so the sweep can say how many GB it freed.
- `lib/worker-delegation.ts`: `reclaimClones` runs only the clone part of `settle`: roster repair, then `reconcileCleanup`. That covers disposal of archived Workers and the archiving of vanished ones (answered gone across Tend), with no mail, naming or talk-back. Upkeep calls it each pass, leaving out the builders it has just archived.
- `lib/profile-workers.ts`: exposes `clones(tend)` and `clonesRoot`.
- `stations/upkeep/memory.ts`: `sweep` in Upkeep's state records the latest sweep (start, clones freed, bytes). Passes that free clones within 10 minutes of each other count as one sweep. A state file without the field reads as no sweep yet.
- Upkeep page: a Clones block shows "Freed N clones, X GB · Nm ago". Each kept clone appears once, under its builder's name, with its reason, e.g. "R-12 · build · … · kept: local commits outside origin".
- Tests (tend.station.test.ts with a stateful workspace fake, tend.view.test.tsx):
  - a landed `reload` case archives its resting builder and frees its clean clone;
  - a landed `install` case waits for the install;
  - held and building cases keep their clones;
  - a clone with local commits is kept and listed with its reason;
  - a builder from before the change is archived on the first sweep after a reload;
  - a bare slot and a slot whose session is gone are swept, and a dirty bare slot is kept;
  - a reopened case's new builder gets a fresh clone;
  - the page shows the sweep and the kept clones.

## Comments
- Landed in tend `f530da6` (sweep, page, `reclaimClones`) and `e3cfb8f`. The first live sweep left 67 builders on the board because their closed cases no longer named them (reopened, or a new session id). `e3cfb8f` also reads the case from the builder's brief (`R-N — title`). Synced to ai-sharing in `bdbf21d2d2`; `e3cfb8f` went live with the setup sync `6f29232924`.
- Measured on the Mac, `~/.local/state/tend/upkeep-workers/workspaces`, with `du -sk` (GB = GiB):
  - before: 162 clones, 268.2 GB;
  - after the first sweep (`f530da6`): 88 clones, 137.7 GB;
  - after `e3cfb8f`: 25 clones, 70.0 GB.
  - The data volume went from 36 GiB free to 185 GiB free over the same time.
- Kept, and listed on the page with their reasons:
  - 14 "ignored local files". Every one holds only build output: interrupted `bun build` temp files (`.<hash>.bun-build` at the checkout root), compiled `native/tend-shell/binaries/*`, `apps/relay/.wrangler/`, `packages/renderer/public/fixture-views/`.
  - 2 "changed or untracked files".
  - 1 "local commits outside origin".
  - Treating those build outputs as rebuildable in `lib/managed-workspaces.ts` `isRebuildable` would loosen the cleanup safety check, so it was left out of this build: a product call for the keeper.
- Left for later slices, as the spec says: clones of other stations (PRs, Workers, backlog on the devbox), and sharing git objects and packages across clones.
