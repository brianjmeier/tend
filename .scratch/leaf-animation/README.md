# Leaf animation — paused progress and resume guide

**Paused and deprioritized by Brian on 2026-09-14. Continue later.**
This is unfinished exploration, not approved product art or a loader migration.
Preservation PR: [draft #189](https://github.com/brianjmeier/tend/pull/189).
Canonical backlog: [UX-10](../../backlog/ui-ux-audit-2026-09-04/issues/10-leaf-loader.md)
and deferred [UX-11 learnings](../../backlog/ui-ux-audit-2026-09-04/issues/11-blender-workflow-learnings.md).

## Latest direction

Use Tend's logo-like leaf in a sketch world: ivory paper, fine paper texture,
graphite outlines, and folds that hinge like paper. Wind is visible as short
drawn strokes. Ride on top of the leaf like a flying carpet or paper plane,
looking forward without showing the space behind the rider. For whole-app
loading, the camera lands into the app first; the leaf continues through the wind
until it settles into the top-left logo. The latest sketch study awaits feedback.

Compact circular loading motion remains a separate placement problem. Larger
context, whole-app and installation loaders should have more elaborate animation.
Variants, skins and realistic leaf treatments are separate exploration, not the
default Tend identity. Blender workflow learnings are retained for later landing
page work and additional assets; that future work has not been implemented.

## Preserved studies

| Study | Editable source / preview | State |
| --- | --- | --- |
| Sketch paper carpet | [Blender](sketch-flight.blend), [movie](sketch-flight.mp4), [rider still](sketch-flight-rider.png), [notes](sketch-flight.md) | Latest iteration; ivory paper, folds and forward rider POV; 8 s, 768 × 480, 24 fps |
| First filled arrival | [Blender](arrival-flight.blend), [movie](arrival-flight.mp4), [notes](arrival-flight.md) | 8 s; green/sage material and external viewpoint superseded by Brian's correction |
| Paper A/B/C | [Blender](paper-exploration.blend), [A](paper-A.mp4), [B](paper-B.mp4), [C](paper-C.mp4), [notes](paper-exploration.md) | Astra xhigh proposed sail/spill, tumble, fold/release; parent authored native Blender scenes. Brian did not love these; none selected. Each 9 s, 640 × 640 |
| Compact circular | [Blender](circular-baseline.blend), [movie](circular-baseline.mp4), [notes](circular-iteration.md) | Circular placement direction retained for future compact work; no final approval |
| Traveling basics | [Blender](accepted-basics.blend), [movie](accepted-basics.mp4) | Brian liked the underlying traveling motion; baseline preserved, not final art |
| Earlier graphic and realistic sprig | [Blender](../../packages/kit/motion/ux-10-study.blend), [compact movie](../../packages/kit/motion/previews/ux-10-compact.mp4), [sprig movie](../../packages/kit/motion/previews/ux-10-large.mp4), [editing notes](../../packages/kit/motion/ux-10-study.md) | Realistic sprig rejected as default; exploration only |

Named before-change `.blend` snapshots are retained for deliberate recovery.
Automatic `.blend1` backups remain local and are excluded from the handoff commit.

## Evidence and limits

- [QA report](qa/README.md), [measurements](qa/measurements.json), browser fixture
  [HTML](qa/index.html) / [controls](qa/preview.js), and screenshots preserve the
  actual-size, loop-join and static-mode investigation of A. This QA does not
  validate the later arrival movies or the baseline automatically.
- A clips the 14 px XS slot in 38/216 frames by at most 0.5625 px in thresholded
  raster analysis. Its narrowest pose weakens recognition at small sizes. See
  [historical comparison](morning-comparison.md) for exact sizes and limitations.
- Preview static mode unloaded all ten videos and showed seven static SVG leaves;
  toggling it off restored playback. OS reduced-motion settings and product
  behavior were not tested. The static SVG is a Lucide-derived fixture control.
- The eight-second arrival and sketch exports contain 192 frames at 24 fps,
  768 × 480. Blender reached their final render frames. The first arrival movie
  reached its endpoint in QuickTime; sketch exported frames and endpoint were
  inspected. See their notes for the precise verification performed.
- All 11 earlier source/export hashes still match [the retained inventory](qa/preserved-assets.sha256).
- [Chronological evidence](plan-evidence.md) records earlier iteration and tool
  limits. A locked Mac interrupted work earlier; native access subsequently
  resumed. That is historical context, not a current blocker or Blender defect.

No app source, loader migration, dependency, install, runtime player, or final
delivery-format change was made. The app seen in arrival previews is a schematic
Blender proxy. It does not match the real responsive UI or implement an overlay
handoff. MP4s are opaque review media; transparent/dark delivery is unresolved.

## Resume from here

1. Review `sketch-flight.mp4` with Brian before further art changes. Do not treat
   this draft PR or historical positive feedback as approval of the latest art.
2. Open `sketch-flight.blend` in Blender 5.2.1 LTS. Select scene `Sketch flight -
   paper carpet`. The forward rider camera, folded paper, graphite meshes, gust
   strokes and app proxy are ordinary editable Blender objects and native keys.
3. Refine the paper folds, drawn character, sense of speed and landing path from
   feedback. Preserve the current version before replacing a comparison movie.
4. Revisit compact loops separately; keep the logo recognizable at actual sizes.
5. After art selection, choose a delivery approach and connect landing to actual
   readiness. Flight should continue during long waits and hand off promptly on
   completion; the eight-second study must not impose a minimum app wait.
6. Design context/install framing, accessible status, reduced/static motion,
   dark appearance and responsive alignment. Then verify lifecycle, cleanup,
   multiple waits, completion, and the required native platform surfaces.
7. Consolidate the captured workflow into UX-11 for future landing-page/assets use.

Use Space for timeline playback, numpad 0 for the camera, F12 for a still,
Ctrl-F12 for animation rendering and F11 to leave the render window. Output paths
inside the blend files still point at the original a85c worktree: change them to
the new checkout before rendering. Preview fixture media paths may also need
updating. No Blender automation should be run headlessly as a substitute for the
user-requested native computer-use workflow.

## Handoff verification

The pause PR includes documentation and review assets only. Verify the retained
inventory with `shasum -a256 -c .scratch/leaf-animation/qa/preserved-assets.sha256`.
The existing `qa/analyze.py` uses local ffmpeg and Python's standard library;
`qa/preview.js` was checked with the existing Bun browser builder. Product tests
are not evidence for unintegrated artwork and were not claimed for this handoff.
