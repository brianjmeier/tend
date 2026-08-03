# 12 — Cards and views

Status: resolved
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

## Answer

The daemon half landed first (slots, the §8 bundler, serving per
fingerprint, view-only rebundle without reactivation) and the face
restoration brought 0.1.7's chrome back on the new wire — both recorded
in the ledger. What closed the ticket is the renderer's half:

- **The loader** (`ui/src/RegionView.tsx`): the bundle rides the same
  bridge every read rides (`fetchViewBundle` on the client port — a
  bodiless GET at the snapshot's own `view.href`; the daemonless fake
  refuses speakably), then becomes a module the one way a webview makes
  one from source without an import map: a blob URL, imported after
  `publishContextViewRuntime()` so the daemon's synthesized externals
  meet the published namespaces. One test builds a real bundle with the
  daemon's own bundler and renders it through the loader — the two
  halves of the §8 handshake pinned against each other.
- **Caching is the href**: the served bundle is immutable per
  fingerprint and the href carries the fingerprint, so the module map
  is app-lifetime, one import per href shared across renders; a new
  fingerprint in the snapshot is the reload signal, and until it lands
  the region stands as it last stood — never a blank. A failed load
  leaves the map and retries once per newer snapshot revision, including
  when a transient bridge failure leaves the href unchanged.
- **Failure never blanks a region**: fetch refused, module not a
  component, view crashing mid-render — each falls back to the default
  interior wearing the labeled failure in the frame's critical dress
  (`This context’s view failed — …` / `crashed — …`), the crash walled
  off by an error boundary that resets for a newer snapshot so good draw
  data can recover without an edit. Copy flagged for Brian's veto.
- **RegionProps lives in `tend/ui`** as a type export (types ride
  d.ts, not the runtime table), pinned exactly as §8 writes it;
  `dispatch` closes over the region's own context id and rides
  `commands.<contextId>.<command>` via the port's `dispatchCommand`,
  rejections carrying the daemon's sentence verbatim.
- **App gates on the snapshot**: `view` non-null renders the loader
  inside the same interior div, null (or broken) the default interior
  exactly as before — so the §6 graying covers custom views for free.
  Nothing else about App changed.
- The `archived` visual state now stages its drawer entries
  (`visual.tsx` passes `getVisualClientOptions(stateName)` — the
  harness fix the face restoration left open).
- **Dependency semantics follow the graph, not filenames**: the entry's
  Bun-resolved runtime import graph is the activation fingerprint. A
  helper reached only by the view rebundles without activation; a helper
  reached by the entry reactivates, side-effect imports included. Passing
  view states are paired to their activation fingerprint, so a failed or
  duplicate-blocked activation keeps the previous code + view together
  until the entry passes.

Gates after the arc-C repair pass: 406 bun / 0 fail · tsc clean ·
sidecar + app build · 62 cargo / 0 fail.
