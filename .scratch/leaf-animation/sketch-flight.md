# Sketch flight — riding folded paper

Brian's latest direction: sketch-like leaf, no green, paper texture and paper
folds; visible wind as short drawn lines; forward-only POV while riding on the
leaf like a flying carpet, with paper-plane inspiration.

## Changes

`sketch-flight.blend` adds an independent `Sketch flight - paper carpet` scene.
`sketch-flight.mp4` is the revised eight-second arrival study.

- Ivory paper with a narrow tonal grain range and shallow surface tooth.
- Thin graphite boundary and a broken drawn spine crease.
- Piecewise spine, tip and side-flap folds, animated coherently across the paper
  and its graphite contours. These are authored shape keys, not cloth simulation.
- Camera sits above the rear portion of the leaf and looks along its forward
  axis. The rear portion continues below the frame; the flight does not orbit
  around to show the space behind the rider.
- Short gray wind strokes move past the leaf, then disappear during arrival.
- The camera separates during landing; the leaf continues to the top-left logo.
  Its stroke gains weight at the destination to remain readable at the small size.

The app remains the earlier schematic layout proxy. Timing, exact app alignment,
loading-readiness transition and reduced-motion behavior are not integrated.

## Visual checks and learnings

The first rider still revealed a thick marker-like contour. The contour tubing
was reduced to a pencil-like stroke, and light intensity was lowered to make
the ivory paper and its fine texture readable. The corrected close-up is
`sketch-flight-rider.png`.

Camera placement within the leaf footprint, looking along its forward axis,
communicates riding more clearly than a camera outside the silhouette looking
back at the object. A fold needs a crease with distinct panels; a smooth bowl
reads as a flexible surface but does not establish folded paper on its own.

Previous exports and source files remain preserved. No app implementation,
dependencies, installations or shared loader changes in this pass.

Blender reached render frame 192. ffprobe confirms an eight-second, 192-frame,
24 fps export at 768 × 480. Inspected the corrected rider still, exported frames
at 2.4 and 7.25 seconds, and the completed logo endpoint. The 11-file original
asset inventory still passes its SHA-256 checks. Perceptual motion approval is
open; these checks do not establish final art acceptance.
