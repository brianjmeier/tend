# Morning comparison — leaf motion

Superseded for larger-animation art direction by Brian's later September 14
feedback: he does not like the previous animations and requested a textured
leaf-riding arrival sequence. See [arrival flight](arrival-flight.md). The
measurements below remain historical evidence, not selection of A.

2026-09-14. Coordinator accepted this provisional preparation split after the
bounded preview QA. Brian has not selected final art. No platform integration
or shared loader replacement is authorized by this comparison.

## Provisional direction by placement

| Existing slot / glyph | A evidence | Preparation direction |
| --- | --- | --- |
| XS 14 / 10 px | Clips in 38/216 frames, maximum 0.5625 px; minimum ink width 2.9792 px | Preserve compact circular baseline |
| SM 20 / 13 px | No thresholded clipping; minimum ink width 3.8729 px, weak recognition during bank | Preserve compact circular baseline |
| MD 30 / 15 px | No thresholded clipping; minimum ink width 4.4688 px | Keep baseline for small-loader preparation; A remains comparison only |
| LG 44 / 24 px | No thresholded clipping; minimum ink width 7.15 px | A is the larger candidate, awaiting visual selection |

These are the four existing discrete sizes, not a proven continuous breakpoint.
Do not infer that A is accepted at every size above 20 or 44 px. Even at LG, the
narrowest bank briefly loses the broad leaf silhouette. The larger context,
startup and installation animations remain a separate creative opportunity.

Measurements are thresholded raster estimates from a 160-square grayscale decode
(ink <128), excluding faint antialiasing. The fixture preserves original glyph
scale using video width = glyph × 4.4/2.4. It does not globally shrink A to fit.
Retaining the baseline is a preparation decision, not a new claim that the
baseline passed the same per-frame measurement or platform acceptance checks.

## Compare the preserved studies

- [Circular baseline](circular-baseline.mp4): compact circular motion with the
  logo character; retain for small-loader preparation.
- [A — Sail and spill](paper-A.mp4): bow catches air, curls, banks and reopens.
  Larger provisional candidate; compare its narrowest bank at ~4.42 seconds.
- [B — Loose-page tumble](paper-B.mp4): two unequal tumbles and opposite curls.
  Preserved exploratory alternative.
- [C — Fold and release](paper-C.mp4): asymmetric fold, fling and unfurling.
  Preserved exploratory alternative with deliberate silhouette loss.
- [Accepted traveling basics](accepted-basics.mp4): earlier broad travel,
  retained as the reference for Brian's accepted underlying spirit.

Editable sources remain `circular-baseline.blend`, `accepted-basics.blend`,
`paper-exploration.blend`, and `../../packages/kit/motion/ux-10-study.blend`.
The paper source contains independent A/B/C scenes. No source or motion export
was changed during this QA/documentation pass. `qa/preserved-assets.sha256`
records the retained files as of this handoff; it is an inventory for subsequent
integrity checks, not a comparison against a pre-QA hash baseline.

## What the QA established

[Detailed evidence](qa/README.md) includes actual-size screenshots, frame bounds,
an isolated browser fixture and static-mode checks. A decodes as 216 frames at
24 fps, nine seconds. Browser playback crossed the loop boundary; the join's
pixel difference is within ordinary frame-change range. Perceptual seam approval
remains open. Static mode displayed the original vector leaf, unloaded all ten
videos, and restored playback when switched off. No OS preferences were changed.

## Texture and remaining decisions

Brian's texture steering is preserved as four unrendered proposals: dry cotton
grain, long fibers, printed face/bare reverse, and creased vellum, compared with
clean opaque matte paper. See [exploration notes](paper-exploration.md). These
need a filled deforming surface and material rendering; the contour-only
Workbench exports do not demonstrate texture.

Blender is blocked by the locked Mac. No unlock workaround, alternate Blender
automation or new render was attempted. Resume native Blender work after manual
unlock; no repeated permission request is needed. Final material, motion choice,
compact tuning, visual seam, dark/transparent delivery and platform acceptance
remain open. No dependencies added/upgraded and no shared app changes.
