# The board camera is a CSS transform on the drawing

Date: 2026-10-09

## Decision

The board's drawing is one `<svg>` with an identity `viewBox` (`0 0 1 1`,
one board unit to one CSS pixel) and `overflow: visible`. The camera is a
single CSS transform on that element, `translate(x, y) scale(s)` from its
top-left corner, at rest and during every gesture. The `viewBox` never
moves, and no element inside the drawing carries a camera transform.

1. **One camera.** `BoardCanvas` keeps one `Camera` (`x`, `y`, `scale`). The
   transform, `toBoard`, `toScreen`, hit testing, comment pins, composers,
   the text editor and a page's edge band all read it. The `surface` div
   around the drawing owns the screen side of the maths, and its pointer and
   wheel listeners take every press on the sheet, because the drawing's own
   box is one pixel.
2. **The drawing is always one composited layer.** The element keeps
   `will-change: transform`, so a pan or zoom moves an already-drawn layer
   instead of drawing the sheet again.
3. **A gesture settles.** Wheel, drag and pinch steer the camera. Fit,
   100%, menu zooms, focus and board switches settle it at once. The resting
   camera follows 160 ms after the last step (`CAMERA_SETTLE_MS`, on the
   injected timers). It decides which pages are drawn live, as stand-ins or
   hidden, over the viewport and one viewport past each edge. It also decides
   whether a page takes input (Select or Comment, at scale 0.4 and above).
   Nothing inside the sheet changes mid-gesture.
4. **Tests read what is shown.** `shownBoard` in
   `packages/renderer/test-support/board-canvas.ts` turns the drawn transform
   and the surface's size into the board region on screen. Tests assert that
   region, never an attribute.

## Why

WebKit, the desktop and iPad engine, maps pointer coordinates into an
iframe inside an SVG `foreignObject` without the SVG's own transforms: the
root `viewBox`, and a `transform` on any ancestor `<g>`, whether set as an
attribute or as CSS. It does honour CSS transforms on HTML elements, and on
the `<svg>` element itself. Pages on the board are opaque-origin frames that
take text selection, picks and control presses (BA-10). Under a `viewBox`
camera, every press in a page landed where the page stood before the camera
moved. A probe with a frame at (100, 150) under `viewBox="0 100 800 400"`
read clientY −30 in WebKit against 70 in Chromium. Under the CSS-transform
camera, both engines read the same point. That holds for frames and shapes
outside the drawing's one-pixel box as well, including negative board
coordinates.

The move also settles the performance question from 51a0e9af7. That commit
already moved the drawing by a transform during a gesture, and swapped in a
new `viewBox` once the hand rested. With pages that use CSS filters, it
paid 233 ms p95 (822 ms max) per frame when panning at 34% in WebKit. With
the camera as an always-composited transform, the same pan measures 18 ms
p95. The only slow frames left are cold tiles in the first two to five
frames of the first pan, up to 242 ms. The numbers and the scripts that made
them are in `backlog/board-artifacts/evidence/board-camera-perf/`.

## Alternatives not taken

- **Keep the `viewBox` camera and draw live pages in an HTML layer above the
  SVG.** It is a smaller change, but shapes drawn over a page would sit under
  it while it is live.
- **Keep pages pointer-less in WebKit.** That is today's behaviour, and
  Brian ruled it out: text on a page must be selectable and copyable in the
  desktop app.
- **Add `will-change` only while the hand moves.** WebKit then drew every
  frame of a filtered pan at 34% from scratch (391 ms p50). The layer has to
  exist before the gesture starts.

## Consequences

- Code that maps between screen and board reads the camera, never the
  `<svg>`'s box or its `viewBox`. The drawing's box is one pixel at the
  camera's origin.
- Browser proofs read the camera from the drawing itself. `cameraOf` in
  `tooling/verification/html-shape-board.browser.test.ts` reads its screen
  CTM, and `camera()` in `tooling/visual/board-proof/proof.ts` reads its
  computed transform.
- WebKit draws only what lies inside the window. The first frame that shows
  filtered page content past the window edge pays for drawing it (up to about
  240 ms on the 16-page fixture at 34%, once per strip). A static probe with
  no Tend code shows the same cost, and no clip, scroll or animation variant
  removes it
  (`backlog/board-artifacts/evidence/board-camera-perf/static-probe-results.txt`).
- Text stays sharp after a zoom. In both engines, a screenshot after
  zooming in matched one taken after `will-change` was removed.

## Drawing over live pages (2026-10-10)

WebKit composites a live page's iframe above ordinary SVG graphics that follow
its `foreignObject`. Native doc diagrams therefore use SVG paint surfaces
inside later `foreignObject` elements. Consecutive drawings share a surface;
pages retain their place in the stack, and handles and previews use the last
surface. Each surface keeps an identity `viewBox`; its HTML offset cancels its
board-space box. The original root SVG remains the only camera, with the same
CSS transform, `toBoard`, input and settled-page rules. An iframe gains no SVG
ancestor transform.

Region clips and geometry are measured in board units. Phone region scaling
changes those displayed coordinates and label pixels, while stored coordinates
remain native offsets from the region. The visible-ink headed WebKit cap probe
passes below 100 ms at 2,000 shapes; its results follow the initial cap proof in
`backlog/board-artifacts/evidence/board-camera-perf/ba12-anchors.md`.

## Pages outside the drawing (2026-10-16)

WebKit lays out an iframe inside a `foreignObject` with the window's page zoom
but draws it without. Under ⌘ zoom 0.8 a 744-unit page laid its text out
930 px wide and clipped it; at 1.1 the text underfilled the page. So the camera
now sits on an HTML element, not on an `<svg>`: one `div` carries the same
`translate(x, y) scale(s)` and holds the board's layers in paint order. Each run
of drawings between pages is its own `<svg>` with the identity `viewBox`; each
page is a plain `div` at its board box holding its frame, after an `<svg>` with
its background, edge band and ring. The region clip paths are the first `<svg>`,
so every drawing that references one finds it earlier in the document. Handles
and previews are the last `<svg>`.
Drawings before a page stay under it and drawings after it paint over it,
without any `foreignObject`. Everything else in this record holds: the camera
is one transform, input maps through it, and pages settle with the resting
camera. The probe and its screenshots at zoom 0.5, 0.8, 1.0, 1.1 and 2.0 are in
`.cache/evidence/pages-outside-svg/` on the branch that made the change.
