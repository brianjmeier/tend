# Arrival flight exploration

Brian's September 14 feedback supersedes the provisional larger-loader choice:
the previous A/B/C animations did not meet his expectations. Preserve them as
history, not selected art. The new brief is to ride above a leaf through the air,
land in the app, then follow the leaf as it reaches the top-left logo.

## First rendered study

`arrival-flight.blend` contains a new independent scene, `Arrival - riding the
paper leaf`, alongside preserved previous scenes. Native Blender UI was available
again during this pass. `arrival-flight.mp4` is the eight-second camera study.

- 0–3.2 seconds: low camera over a filled, bending paper leaf, with moving air
  flecks and a close view of charcoal/sage cotton grain.
- 3.2–5.4 seconds: camera separates from the leaf and rises into the app view.
- 5.1–7.8 seconds: leaf continues toward the upper-left destination, flattens,
  and resolves from filled paper into the familiar outline and stem.

The app is a deliberately schematic Blender layout proxy. This does not yet
match the real app's responsive geometry or implement the final overlay handoff.
The shape follows sampled logo-like Bezier contours, with an approximation of
the original SVG arc. Paper has radial surface topology, UV-anchored procedural
grain, shallow bump, thickness, and two animated deformation shapes. No cloth
simulation, add-ons, image textures, or dependencies were added.

## Product behavior to explore after the visual direction

This is an arrival sequence, not a repeating eight-second spinner. A production
version should allow the flight section to continue while loading, then begin
the landing when the app is ready. It should not impose an eight-second minimum
wait. Reduced motion should reveal the app with a stable logo, without the riding
camera. Context loading and installation need their own entry/exit framing.

## Open art questions

Evaluate whether the camera actually feels carried by the leaf; whether the
grain feels like paper rather than fabric; whether the pullback has enough air
and depth; and whether the final drift feels natural rather than a straight UI
translation. This first study establishes a reviewable sequence, not final art.

No app source, shared loader, dependencies, or installed Tend files changed.

## Verification

Blender rendered through frame 192. ffprobe confirms 768 × 480, 24 fps, 192
frames, eight seconds. QuickTime opened the export and reached its eight-second
endpoint, showing the leaf at the top-left logo position. Close texture and
docked stills were inspected; the final movie thickens the outline relative to
the earlier docked still. All 11 preserved original source/export hashes still
match their inventory. This is visual exploration, with no product integration
or runtime test claims.
