# UX-10 Blender moving studies

Paused and deprioritized by Brian on 2026-09-14. These are earlier studies;
the latest sketch-paper flight and complete resume station are indexed in
[the progress handoff](../../../.scratch/leaf-animation/README.md).

Review studies, not approved product assets. Brian's feedback gates final art.
The existing application loader is unchanged.

Brian's feedback: realistic leaves do not fit Tend's default visual language.
The sprig is retained as an exploratory study, not the selected default. Core
stylized leaf-in-wind motion and optional variants/skins will be discussed
separately; task organization is pending clarification.

## Files and scenes

- `UX-10 Circular Eddy - compact`: current subagent-directed iteration after
  Brian requested circular motion appropriate to app placement. Same graphic
  leaf, compact circular travel, independent banking and one subtle flutter.
  Frames 1–216, 24 fps, 640 × 640; current `previews/ux-10-compact.mp4`.

- `ux-10-study.blend`: editable Blender 5.2.1 LTS source. The original default
  scene is preserved; choose either named study using the top-bar scene selector.
- `UX-10 Leaf on the Wind`: corrected after Brian clarified that the leaf itself
  travels through the air. Existing Lucide outline represented as editable Bezier
  curves, a centered Empty for a traveling path and turns/tilts, and a small
  Simple Deform blade flutter. Frames 1–192, 24 fps, 800 × 480. Review export:
  baseline retained in `.scratch/leaf-animation/accepted-basics.mp4` at repo root.
- `UX-10 Sprig Study`: original leaf meshes with Open leaf, Uncurl and Tip follows
  wind shape keys; a growing Bezier stem and shared breeze Empty. Frames 1–192,
  24 fps, 800 × 600. Review export: `previews/ux-10-large.mp4`.

The compact source geometry comes from this directory's `build-lottie.ts`,
which carries the Lucide leaf (ISC). The sprig geometry is authored for this study.

The wind-carried leaf replaces the initial anchored compact preview at the same
export path. It lifts, travels across, catches a gust and floats back within a
fixed camera. No realistic material, plant growth, or stem attachment belongs to
this default direction. The larger sprig file is unchanged, for skins exploration.

## Editing and export

Open the blend file, select the named scene, and use numpad 0 for the orthographic
camera. Space plays the timeline. Select the wind Empty and open the Graph Editor
to refine travel/turn timing. In the graphic scene, select the blade to adjust the
keyed deformation angle. In the sprig scene, select a leaf and edit its shape keys
or their animation; the timeline markers separate entry from the proposed idle
segment. The preview contains entry once, then breeze; it is not an approved
end-to-start loop.

F12 renders a still for composition inspection. Ctrl-F12 renders the animation to
the scene's configured MP4 path; F11 returns from the render window. Output paths
currently point into the a85c worktree: change them if opening another checkout.
Keep preview exports distinct from eventual application-delivery assets.

Blender 5.2 uses `render.image_settings.media_type = 'VIDEO'` before selecting
MPEG4/H264 under `render.ffmpeg`. The older `file_format = 'FFMPEG'` assignment
was rejected in this version. Native RNA inspection established the current
property and enum. No export add-on was used.

Blender's [animation rendering guide](https://docs.blender.org/manual/en/latest/render/output/animation.html)
also describes image-sequence rendering and subsequent video encoding. Direct
MP4 is convenient for these short disposable review exports. For expensive final
renders, evaluate frame sequences for resumability before choosing the pipeline.

## Dependencies and delivery limits

None added or upgraded. Blender 5.2.1 LTS is an existing external authoring tool;
its native Workbench renderer and bundled video encoder produce these previews.
Vite 8.1.4 and the repository's other existing locked dependencies were restored
with the coordinator's frozen install for baseline fixture inspection. No manifest
or lockfile changes. No Blender runtime or animation library is added to Tend.

MP4 is selected only for human review. Transparent playback, inherited color,
dark appearance, reduced/static motion, actual-size readability, loop joins,
completion/cleanup and macOS/Linux application proof remain integration work.

## Learnings to consolidate in deferred UX-11

- Verify Blender's actual window after an apparent connection or paste failure.
  Two paste calls reported timeouts even though the complete command arrived;
  checking before retrying prevented duplicate scene creation.
- A native-console script can create ordinary editable curves, meshes, modifiers
  and keyframes; the blend file remains inspectable through the standard UI.
- Validate one still before rendering a full motion study.
- Separate a one-time unfolding entrance from an idle loop. Matching endpoint
  poses alone does not establish matching velocity or a seamless join.
- Keep compact geometry simple; use larger studies to explore depth and multiple
  leaves without assuming that those details survive a 10–15 px glyph.
