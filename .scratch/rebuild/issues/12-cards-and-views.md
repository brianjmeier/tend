# 12 — Cards and views

Status: ready-for-agent
Blocked by: 06, 08
Plan: §8 (views), §9 (default card), §2 (Card, Draw, View), §6
(view-only reload)

Both card slots drawn and rendered; the view pipeline; the region as
props.

## What must be true

- `sessions.draw(id, card)` lands in the caller's slot; authorship is
  wire truth; the default card renders the context slot in print, the
  agent slot in the hand.
- `DefaultCardDraw` pinned: `{title?, chips?, tone?}`, tones
  neutral/active/warning/critical; either slot draws any subset.
- `tend.view.tsx` beside the entry, default-exporting the component;
  `RegionProps<Region, Card>` exactly as §8 including `dispatch`
  (rejects speakably).
- Pipeline: fingerprint tick → browser-target bundle (react/tend-ui
  externals, §2 view bound in `context-view-surface.ts`) → served by
  the daemon → blob import; app supplies singletons via import map.
- Absent view → default view; crash → error boundary → default view
  with the labeled failure.
- View-only change rebundles without reactivating the context; an
  entry-graph change reactivates (settles 04's note).
- The user's draws land in the context slot; loop may repaint;
  authorship still says app.

## Salvage

The view bundler exists in the archive — copy, trim to §8, own.

## Added scope (Brian, 2026-08-03)

The UI does not change: 0.1.7's face is the contract. This ticket
therefore also restores, on the new wire:

- **Drag-to-move** between regions (the canvas's move gesture — never a
  menu), with the drag preview and drop-target treatment.
- The region/status visual language the templates will draw ("Watching",
  "Ready", region CTAs, PARKED grouping) — via draws + views, not core.
- The session-card body layout exactly as 0.1.7 rendered it (open
  button wrapping title+state, icons beside).
