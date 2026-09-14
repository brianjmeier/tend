# Paper-leaf exploration — Astra xhigh

Brian requested creative paper bending, an Astra xhigh subagent, open exploration
and multiple versions. `/root/paper_leaf_exploration` (gpt-6-astra, xhigh) proposed
three distinct mechanisms. Parent created all three through Blender computer use.
The preceding subagent was interrupted when Brian requested the explicit model.

## Studies

All use the logo-derived monochrome outline, 640 × 640, 24 fps, nine seconds.
`paper-exploration.blend` holds independent scenes plus preserved prior studies.
No app implementation or final art acceptance is implied.

- `paper-A.mp4`, scene `Paper A Sail and spill`: broad bow catches the wind;
  tip curls at the crest, the cup spills into a long-axis bank, then recovers.
- `paper-B.mp4`, scene `Paper B Loose-page tumble`: two unequal end-over-end
  turns, with opposite curl around the second catch. Open glides separate turns.
- `paper-C.mp4`, scene `Paper C Fold and release`: asymmetric diagonal folding,
  brief narrow pose, lateral fling, then unfurling into a bowed return glide.

The source uses full scene copies and converts the source outline curves into
editable mesh copies. Both stem and blade have coherent Open logo, Catch air,
Tip curl, Twist, Fold right, and Fold left shape keys. Root flight and deformation
are sampled into native keys. This is a stylized shape-key study, not a cloth
simulation. Timing, key strengths and meshes remain editable in Blender.

The subagent favors A as the strongest first direction. B explores playfulness
and brief edge-on silhouette loss; C explores a more graphic transformation.
These are deliberately exploratory amplitudes, not tuned compact UI assets.
If a folded outline reads as wire, a later study may explore a flat opaque
interior to hide overlaps; that proposal is not implemented here.

## Verification and limits

Blender final render frame 216 observed for all three exports. A and B opened in
existing QuickTime and played from the beginning to the nine-second endpoint.
Inspected A at 4.7 seconds and B at 2.7 seconds to confirm distinct deformation.
C also played to nine seconds; its narrow fold was inspected at 3.4 seconds.
It is the most abstract study and temporarily loses much of the leaf silhouette.
Original accepted broad-travel and compact circular baselines are retained
separately in this directory. No visual comparison claims at real device sizes,
no full repeated-loop seam acceptance, and no macOS/Linux product QA yet.

## Texture exploration requested

Brian additionally requested exploring texture on the leaf surface. The Astra
xhigh art-direction agent has been asked to propose multiple material variants,
including fine grain, soft fibers, and crease treatments, with a clean control.
Preserve the logo language, circular wind motion, and paper deformation. Compare
the treatments at small loader sizes and in the larger loading-state studies.
This is an exploration request, not selection of a textured default.

The agent returned four proposed directions: dry cotton paper (fine matte tooth,
its preferred first texture study); long-fiber paper (sparse directional strands);
printed face/bare reverse (a reveal during B's tumble); and creased vellum (a
fold-memory treatment for C). Compare each to clean opaque matte paper with the
same motion and lighting. Keep grain anchored to the undeformed sheet's UVs so
it follows folds. At tiny sizes, prioritize broad face/reverse or crease shading;
fine grain should merge into an even tone. These remain unverified material
proposals, not rendered assets or validated node settings.

The current exports are flat contour meshes rendered in Workbench; no textured
paper surface has been built or rendered yet. A material study needs an actual
surface and an appropriate material renderer before it can substantiate a texture
comparison. Preserve A/B/C and the accepted baseline when making those studies.

## Dependencies

None added/upgraded. Existing Blender 5.2.1 LTS, native Workbench and its bundled
H.264 encoder; existing macOS QuickTime for authorized export inspection.
No add-ons, simulation packages, runtime players, manifest or lockfile changes.
Existing Vite/repository frozen dependencies were used only for earlier baseline
UI inspection. See canonical dependency-decisions.md for restored-package choice.

## UX-11 learnings

Bounded provisional-A size/seam/static-mode QA is recorded in `qa/README.md`,
with an isolated browser fixture, screenshots and exported-frame measurements.
The study clips the XS slot and loses recognizability during its narrowest bank.
Static resource unloading and restoration were verified in the preview only.

Coherent deformation across both logo paths makes a stronger paper impression
than rotating the icon or bending its blade alone. Shape-key copies retain the
original vector study while allowing bold folds. Separate concepts by physical
event (catch/spill, tumble, crease/release), not just speed or amplitude. Keep
baselines before exploring, and inspect exported deformation moments as well as
the recognizable endpoint. Native QuickTime playback worked after browser and
Blender-player selection issues; neither issue established an invalid export.
