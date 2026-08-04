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

## Amendment 02 closure (2026-08-03)

The approved explicit-reload law now replaces automatic activation for
every running context, view-only edits included:

- Discovery still builds and validates on change, but hosting stages the
  newest passing whole-directory fingerprint in strict
  `pendingVersion`. The active code, loop, commands, arrivals, draw and
  exact-fingerprint view continue together until `host.reload` promotes
  the staged pair. Failed edits narrate `reload-failing`; a later passing
  edit becomes the newest ready pair. Boot/restore still activate current
  disk state, including the established default-view fallback when the
  first view build is broken.
- `host.reload` is a strict `{contextId}` procedure and answers the exact
  accepted `{fingerprint, revision}`. The client waits for that committed
  revision, so a newer pending build racing the RPC cannot masquerade as
  its publication. The existing generic POST bridge already carries the
  route; no redundant Rust arm was added.
- The app shows the one approved global `Reload all contexts` action only
  while a context is pending (or its requested handoff is still being
  presented), and iterates the per-context procedure. React commits the
  affected interiors `inert` before any RPC begins; they stay inert across
  both daemon→snapshot and snapshot→bundle-render gaps. The barrier clears
  only after the exact component commits, or after three failed immutable
  bundle attempts settle into the existing labeled `DefaultContextView`
  fallback. This bounds permanent module/fetch failure without adding
  words or letting old controls dispatch into new code.
- The held M8 test now pins the amended law: a merely pending replacement
  changes nothing about the active pair, whose dispatch still works; after
  explicit reload the new pair stands whole. The retired waiting sentence
  is absent.
- Real-browser QA used `visual.html?state=pending` at 1280px and the dark
  twin at 720px. The action matches the app-bar framing; after click it is
  disabled and the affected region's controls leave the accessibility
  tree, while unaffected regions remain operable. Console: no errors.

Amendment implementation gates: 465 Bun / 0 fail (1,430 expectations) ·
both TypeScript projects clean · sidecar + app build clean (the existing
large-chunk warning remains) · 62 Cargo / 0 fail. Final simplify and
independent adversarial review are still pending; this does not declare
arc C closed.

## Independent GO-review repair (2026-08-03)

The second review's filtered-region presentation blocker is repaired and
pinned at every timing boundary: search before click, during the reload RPC,
and after receipt. Hidden default views settle only after the exact receipt
revision; hidden authored views require the exact immutable fingerprint, keep
a mismatch fenced, and remount from the replacement href. The sole visible,
ARIA, and tooltip action remains exactly `Reload all contexts`; no per-region
control or new fixed product sentence was added.

The same repair tranche also closes the review's logical symlink-alias,
orphan-cleanup lifecycle, post-publication scheduler-throw, and global alive-
cap findings. Full evidence is recorded in `../progress.md`. Ticket 12 and Arc
C remain open pending the fresh simplification, independent re-review, root
gate record, and explicit-path commit.

## Final-review retirement-contract repair (2026-08-04)

The approved public terminal-operation repair changes no card, region, drawer,
reload, or authored-view surface. Durably accepted spawn and revive operations
detach at the persisted state boundary, so their existing session cards and
terminal processes survive daemon shutdown exactly as before. Only unaccepted
operations retire. No visible, title, ARIA, tooltip, action, or authored
`tend/ui` copy was added or changed.

## Final GO-review repair (2026-08-04, uncommitted)

Two final review gaps in this ticket's view/reload boundary are repaired
test-first without changing the per-context route or approved chrome:

- Discovery now collects `tend.view.tsx` with the same alias-faithful
  logical/physical Bun graph machinery as `tend.context.ts`, using the actual
  browser target and runtime-external module table. View-only external file and
  directory transitives, aliases/same-byte retargets, cycles, and
  dangling/restored edges change `whole` while `activation` remains stable.
  A real `buildContextViewModule` pin proves the bundle changes with the
  fingerprint.
- `host.reload` now uses the existing generic invocation envelope. One stable
  client-minted id rides every replay of one logical per-context reload. A
  strict daemon 400 releases the batch as the existing speakable error;
  post-write bridge/framing/JSON/receipt ambiguity keeps the batch and interior
  inert, reconnects/resnapshots with existing recovery, and replays until the
  daemon's stored receipt is recovered and then presented. Abort removes the
  recovery/publication listeners, and a new batch gets a new id.

The daemon store pins both successful and refused `host.reload` replay without
running activation twice. The native boundary pins timeout, early close,
truncation, and malformed response only after reading the complete request.
No visible, title, ARIA, tooltip, route, bulk procedure, or authored-view copy
changed. Ticket status remains resolved for implementation; Arc C remains IN
FLIGHT pending fresh simplification, independent review, and root gate.

## Zero-finding review repair (2026-08-04, uncommitted)

The final independent zero-finding review's view/reload findings are repaired
without changing the approved chrome or authored-view surface:

- Browser-target graph bytes now come from the same Bun build's actual loaded
  module paths. Logical importer/specifier/kind edges remain explicit, but no
  runtime-default resolution can discard a browser-conditional target.
  Conditional exports and legacy browser-field packages are pinned against
  real `buildContextViewModule` changes: `whole` changes and `activation`
  stays stable.
- The App captures each pending fingerprint with its context id at click.
  `host.reload` accepts that exact target; replay of an already-active target
  returns it without consuming a newer ready pair. The client retains the
  same-ID answer through ambiguity and acknowledges only after exact decode.
  Answer-store failure remains ambiguous, retained answers survive ordinary
  pruning and restart, and the exact procedure answer is never reconstructed
  by a second activation.
- Presentation receipts are held in a `Map`, so `toString`, `constructor`, and
  `__proto__` context ids receive the same default/custom exact-fingerprint
  fence as every other id.

No visible, title, ARIA, tooltip, action, route, bulk procedure, installer, or
authored `tend/ui` copy changed. Ticket status remains resolved for
implementation; Arc C remains IN FLIGHT pending the root gate and fresh
independent zero-finding review.

## Final zero-review atomic receipt repair (2026-08-04, uncommitted)

The last durable-replay crash window is closed at the existing StateWriter
boundary. For a retained successful `host.reload`, the exact accepted
fingerprint/revision receipt and retain lease now enter the same persisted
document revision that promotes the code/view pair. The daemon's generic
answer store recognizes the already-present exact answer and performs no
second write. A replacement daemon therefore finds the invocation before
procedure dispatch even after a newer disk version boots and more than the
ordinary 512 answers pass through the store.

Real StateWriter + ContextHosting + Unix-socket coverage pins the former
commit-before-answer-store failure, replacement boot, newer disk activation,
ordinary pruning pressure, exact replay, and one procedure entry. Persistence
and activation-preparation failures pin the inverse: neither activation nor
receipt commits. Existing queued/newer and concurrent reload tests now carry
retained receipts through the same transaction. No renderer, client flow,
visible/title/ARIA/tooltip text, route, bulk procedure, or authored-view
surface changed. Ticket status remains resolved for implementation; Arc C
remains IN FLIGHT pending mandatory simplification, independent review, and
the root gate.

## Arc C root gate closure (2026-08-04)

The mandatory simplification and fresh independent review closed at zero MUST,
zero SHOULD, and zero NOTE. Root independently passed 591 Bun tests, both
TypeScript projects, both production builds, 63 Cargo tests, diff/copy audits,
and light/dark/responsive real-browser verification of the exact global reload
action and inert presentation barrier. The authoritative evidence is
`../gate-arc-c.md`. Ticket 12 and Arc C are resolved.
