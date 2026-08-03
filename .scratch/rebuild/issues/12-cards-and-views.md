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
