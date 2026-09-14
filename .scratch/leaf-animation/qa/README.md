# Provisional A — bounded preview QA

2026-09-14. Coordinator authorized size, seam and reduced/static-motion checks;
this is not art acceptance or shared-app integration. A/B/C and both baselines
are preserved without modification.

## Findings

The 9-second A export decodes as 216 frames, 640 × 640 at 24 fps. The standalone
fixture uses the existing 14/20/30/44 px boxes and 10/13/15/24 px glyph scale from
`packages/kit/src/loader.tsx`. Video CSS width is glyph × 4.4/2.4, accounting for
the Blender camera and authoring domains; simply fitting every video into its
slot would shrink the original glyph inconsistently. DOM measurements confirmed
all four box dimensions. Browser screenshots inspected at 4.70s and 4.42s.

| Slot | Thresholded overflow | Minimum projected ink width |
| --- | --- | --- |
| XS 14 px | 38/216 frames, maximum 0.56 px | 2.98 px |
| SM 20 px | none | 3.87 px |
| MD 30 px | none | 4.47 px |
| LG 44 px | none | 7.15 px |

These measurements use a 160-square grayscale decode and threshold 128;
antialiased faint pixels are excluded. They are raster estimates, not exact
geometry bounds. At the narrowest bank, frame 107 (~4.42s), the leaf becomes a
thin angular mark. Screenshots substantiate weaker recognition in XS/SM; even LG
briefly loses the familiar broad leaf silhouette. Larger slots fit, but fit alone
does not establish recognizability or pleasant repetition.

Preferred next settings: keep A's full paper motion as the larger exploratory
candidate; retain the compact circular baseline for tiny use pending review.
For a compact A variant, first reduce orbit radius and bank/deformation amplitude
rather than shrinking the whole glyph. A uniform scale of at most ~0.926 would
only remove measured XS overflow, with no antialiasing margin and even weaker
recognition; it is not the recommended solution. No motion setting changed here.

## Loop join

Mean absolute grayscale difference across the last-to-first join is 2.066/255,
versus median 1.422 and maximum 5.026 for adjacent frames. The join is at the
77.2nd percentile of ordinary frame changes, so it is not a gross pixel-change
outlier. This metric does not establish continuity of velocity or a perceptually
invisible seam. Browser playback was observed at 8.416s, then 3.818s with
`paused:false`, establishing continued playback across the boundary. Continuous
human review of the seam remains an art decision; no seamlessness claim.

## Reduced/static motion

The preview uses the original Lucide vector leaf (ISC) as its static fallback,
not a newly rendered Blender still. Toggling static mode visibly displays the
centered leaf in every slot. All ten videos were inspected: paused=true,
src=null, readyState=0, currentTime=0. All seven slot images were loaded and
display:block. Switching back restored all ten videos to readyState=4 and
paused=false. The fixture subscribes to prefers-reduced-motion; actual OS
preference switching was not exercised. These checks apply only to the fixture.

## Review artifacts

- `index.html`, `preview.js`: isolated light-appearance fixture with exact-size
  slots, representative Connecting / Opening the desk / Opening Tend placements,
  A/B/C comparison, pose scrubbing, loop-join playback and static mode.
- `deep-bank.png`, `narrowest-bank.png`, `reduced-motion.png`: browser screenshots.
- `analyze.py`, `measurements.json`: reproducible export analysis and per-frame
  thresholded bounds. Run `python3 .scratch/leaf-animation/qa/analyze.py`.
- `static-leaf.svg`: existing graphic silhouette with study stroke width.

With the existing desktop Vite server on port 5197, open:
`http://127.0.0.1:5197/@fs/Users/brianmeier/.codex/worktrees/a85c/tend/.scratch/leaf-animation/qa/index.html`.
The browser tab is retained for review, paused at 4.42s with boundaries visible.

## Remaining visual decisions and limitations

Brian's texture direction is preserved in `../paper-exploration.md`: dry cotton,
long fibers, printed face/bare reverse, creased vellum, plus clean opaque control.
These require a filled deforming paper surface and material rendering; no texture
has been rendered. Native Blender control was blocked because the Mac is locked
and automatic unlock failed. Browser fixture work remained possible and completed.
Resume Blender work after manual unlock; no alternate control workaround used.

Dark/transparent delivery, actual platform UI, wait lifecycle behavior and final
art approval remain outside this preview result. No shared UI or main study edits.
No dependencies installed/upgraded: existing ffmpeg/ffprobe and system Python were
used for read-only decoding/analysis, existing Bun for syntax bundling, and the
already running Vite server for the fixture. Bun browser bundle check passed.
No runtime test suite pass is claimed for isolated preview assets.
