# UX-10 — leaf animation launch lane

Supervisor task: `01a09d6d-b63a-7712-b413-9cc2e5b84ea0`.
Coordinator: `01a09c27-6e97-7581-9014-b8fd1f9aee4b`.
Canonical ticket: `/Users/brianmeier/.codex/worktrees/80fb/tend/backlog/ui-ux-audit-2026-09-04/issues/10-leaf-loader.md`.

## State

Resumed by Brian's explicit "yeah, fix it please" after clarification of the
traveling graphic leaf. Corrected study rendered for visual feedback. External
MP4-player QA remains incomplete; native scene playback is now observed.
Preview-only Blender assets created; no application-code edits, publication or PR.
Clean worktree HEAD verified as authorized main:
`41c5be931eb079b3cf4daf2d8c3848e1e0fec884`.
Read AGENTS.md, rebuild plan, canonical launch workflow, reviewer contract,
base reconciliation and UX-10. Canonical decisions supersede old motion studies.

## Findings and provisional slices

Source search confirms the shared loader already exists in
`packages/kit/src/loader.tsx`, with motion tables and export tooling under
`packages/kit/motion/`. Loading sites already reference it across renderer
opening, desk, board, terminal, sidebar and transcript surfaces. Search evidence
does not establish runtime behavior or complete the loading-site inventory.

Proposed sequence, pending completed inspection and coordinator reservations:

1. Blender motion study and Brian's concrete moving-preview checkpoint. Keep
   editable source, preview, export and editing instructions in
   `packages/kit/motion/`; evidence in `.scratch/leaf-animation/`.
2. One focused UX-10 integration PR: agreed motion assets and shared loader
   component/tests only. Reconcile inconsistent loading sites first; request exact
   additional path reservations if actual gaps require caller changes. Preserve
   current tokens; reserve any generated motion CSS changes with its owner.

Final exact file ownership and export format are not yet determined. No request
to occupy an implementation slot while blocked. Do not replace app styling,
install software/dependencies, or alter runtime/configuration to unblock this lane.

Verification planned: observe current and proposed motion at compact/full-page
sizes, light/dark, reduced/static motion; short/long waits, concurrent loaders,
completion and cleanup; meaningful existing loader tests and changed behavior
tests; design-system/contrast checks when relevant; actual macOS and Linux
playback QA. Coordinate shared test config with coordinator/reviewer. None of
these runtime checks has run here.

## Blocker evidence

Inspection date: 2026-09-13 local (2026-09-14 UTC).
Filesystem inventory found `/Applications/Blender.app/Contents/Info.plist` and
`/Applications/Blender.app/Contents/MacOS/Blender`.
Computer-use invocation: `let blender = await cua.getApp("Blender");`.
Expected: select/launch Blender and return initial UI state for inspection.
Actual: after 443 seconds, `Computer Use server error -10005: timeoutReached`;
API documentation returned but no Blender UI state or preview.

Brian's launch hard-stop rule applies: pause, report evidence, and await direction.
No retry, tool repair, fallback animation pipeline, or detour authorized by elapsed
time. Need Brian's direction on retrying computer use after availability is
restored. Visual-direction discussion remains pending actual preview access.

## Resumption and preview dependency blocker — 2026-09-14

Brian: "now blender is open, continue". Repeated `cua.getApp("Blender")`
successfully returned the Untitled Blender 5.2.1 LTS window in 3.8 seconds.
Screenshot showed default scene and first-run Quick Setup; clicked Continue
with default options. No custom settings changed. Original connection blocker
is cleared; no Blender animation source or preview created yet.

Read shared loader, motion tables/export README, design-system contract and
desktop Vite configuration. Existing compact glyph sizes are 10/13/15/24 px in
14/20/30/44 px boxes. Source confirms separate stem/blade motion, delay/minimum
stay, completion settling, static fallback, and reduced-motion opacity behavior.
These are code findings, not playback evidence.

Attempted existing fixture harness with
`bun run dev --host 127.0.0.1 --port 5197 --strictPort`.
Expected: local fixture server for `visual.html?state=kit` and `kit-dark`.
Actual: exit 127, `/bin/bash: vite: command not found`.
No install or dependency repair attempted. Standing hard-stop applies anew;
request coordinator/Brian direction for approved dependency provisioning or
access to an existing matching-base fixture server.

Exact proposed preview-only paths for coordinator reservation once resumed:
`packages/kit/motion/ux-10-study.blend`,
`packages/kit/motion/previews/ux-10-compact.mp4`,
`packages/kit/motion/previews/ux-10-large.mp4`,
`packages/kit/motion/ux-10-study.md`, and this scoped evidence directory.
MP4 is a review preview proposal, not the decided application playback format.
Initial proposed visual study: compact leaf with clearer flexible blade follow-
through; larger scene of a sprig opening and responding to a passing breeze.
These are directions to discuss with Brian, not accepted designs or completed
assets. Final implementation paths remain subject to preview decision and
coordination; no product edit reservation assumed.

## Brian's additional direction — 2026-09-14

Keep the main animation task focused. Capture reusable learnings from actual
Blender work for a later return to this workflow when building the landing page
and potentially additional assets. Deferred backlog intake is recorded in
`issues/01-blender-workflow-learnings.md`; coordinator owns canonical intake.

Brian also requests a distinct, more elaborate Blender animation for larger
loading surfaces, including context loading, whole-application loading
(interpreting his phrase "loading the whole animation"), and installation.
This is a separate animation from compact leaf loaders, not merely a larger
render of the compact asset. Include concrete previews in Brian's HITL review.
Exact placements, export format, and implementation reservations remain to be
reconciled with the coordinator and installation lane. Do not infer determinate
progress from decorative motion or delay completed work. This direction does
not resume the blocked computer-use workflow.

## Moving studies — 2026-09-14

### Brian's visual feedback

Brian: "tend is clearly not an app for a realistic leaf, but we can have variants,
skins for the animation and the 'leaf on the wind' animation proper a saperate
converations".

The realistic sprig is not the direction for Tend's default animation. Preserve
the study as exploration only. Core leaf-in-wind motion should fit the app's
simple graphic language; optional variants/skins are a distinct exploration.
Clarification pending on task split: two new tasks with this supervisor retaining
coordination, or core here plus a separate skins task. No new tasks dispatched
until that structure is clear. This feedback does not clear playback QA or
approve application integration.

Coordinator relayed standing dependency authorization and successful frozen
install. Read canonical `backlog/dependency-decisions.md`. Vite 8.1.4 now runs
the existing kit fixture at 127.0.0.1:5197 (sandbox localhost bind required a
successful standard escalation). No dependencies added or upgraded; manifests
and lockfile unchanged. Blender 5.2.1 LTS was already installed.

Observed current light fixture at real XS/S/M/L dimensions and triggered its
2.4-second wait: Waking state appeared and later returned to Revive. This is
limited manual baseline evidence, not full transition timing or platform QA.
Dark fixture loaded; its motion inspection remains incomplete.

Created compact and sprig scenes in Blender via its native Python console,
opened through computer use. Saved `packages/kit/motion/ux-10-study.blend`.
Compact uses existing Lucide bezier source (ISC) with keyed rotation/drift and
a native blade deformation modifier. Rendered six-second H.264 preview.
Sprig is an original three-leaf mesh study, native shape-key unfolding and
tip deformation, eight-second entry-plus-breeze preview. Actual render inspected
for composition before animation export. Entry frames 1–48; proposed idle
segment 49–192 with a matching boundary pose at 193. Seam velocity still needs
verification; do not claim a seamless product loop yet.

Two long console pastes reported clipboard-read timeouts, but screenshots proved
the complete commands were already in the console. Pressed Return once after
verification, without repasting or changing settings. Blender remained available.
An outdated `file_format='FFMPEG'` assignment was refused in 5.2; inspecting
native RNA showed `image_settings.media_type='VIDEO'`, which succeeded. This
was ordinary correction of the study command, not a missing dependency.

Reserved preview paths confirmed by coordinator. Brian was offered larger
directions (sprig, loose leaves, sculptural single leaf); with no response yet,
created the stated sprig study for feedback. No final visual choice inferred.
Next: inspect moving exports, get Brian's feedback, refine within preview scope.
Final runtime format and integration reservations remain undecided.

Both exports completed in Blender: render window reported final frame 144 for
compact and 192 for sprig. The sprig MP4 initially displayed its rendered plant
in the in-app browser. Clicking its video control then returned "Inspected target
navigated or closed"; follow-up observation exposed the browser's "This page
crashed / 127.0.0.1 crashed unexpectedly" page. No browser repair, format switch
or alternate-player workaround attempted. Playback QA is incomplete, and lane
paused under standing hard-stop pending direction. Files are available for
Brian's visual feedback; export completion alone is not full motion acceptance.

Generated `.blend1` backup moved into this scoped scratch directory to keep
the reserved motion directory free of incidental backups. `git diff --check`
passed (no tracked product changes). No runtime test suite run this preview turn.

## Centralized direction and native-player attempt — 2026-09-14

Coordinator relayed Brian's decisions: use Blender's existing player; keep simple
graphic default in this task; separate skins task owns optional exploration.
Skins task `01a09da5-997a-73d3-8f34-6573893bbf4f` received read-only artifact
handoff and known limitations. It owns `.scratch/animation-skins/` in fe92,
not this lane's motion files. No simultaneous Blender UI work authorized.

Invoked View Animation by keyboard, then verified the exact Render > View
Animation command in Blender's F3 search and activated it. Editor remained
visible; no player window was returned. Two attempted menu clicks reported
windowNotFoundAtPosition, so keyboard search was used to invoke the same command.
Bundle-ID selection disclosed two app paths: `/Applications/Blender.app` and
`/Volumes/Blender/Blender.app`. Explicit installed-path selection succeeded and
showed the editable study. Selecting the other instance to locate playback
timed out after 35 seconds. A read-only `ps` inventory was sandbox-denied and
was not escalated. These facts do not establish that the MP4 is invalid or
that Blender's player crashed; only that playback could not be observed.

Paused under standing unexpected-blocker rule. Report to coordinator only; no
duplicate Brian question. Recommended next direction: allow existing QuickTime
Player to verify these MP4s, or have Brian expose the Blender player window.
No further tool/environment changes or alternate-player attempt made.

## Corrected core direction — leaf traveling through wind

Brian clarified: "Is a leaf (that looks similar to our logo today, same design
lang) that moves through the wind", then confirmed the interpretation and asked
"yeah, fix it please". This explicitly resumes preview correction. The leaf
travels through air; it is not anchored at its stem. Sent this direction to the
coordinator before edits.

Changed the existing graphic scene to `UX-10 Leaf on the Wind`. Recentered the
same Lucide geometry on its visual center; keyed a bounded eight-second flight
path, turns and small pitch/yaw/flutter. Flat monochrome rendering preserves
the logo language. Preserved the realistic sprig unchanged for separate skins.
Saved the blend file and replaced the reserved compact MP4 export.

Native Blender viewport playback observed at frame 62 and later 147, reporting
24 fps, with visibly different position/orientation along the path. This is
positive authored-motion playback evidence, not exported-file playback proof,
actual compact-size readability, full loop-seam verification, or product QA.
No app implementation, new dependency, manifest or lock change.

## Subagent exploration and paper variants

Brian liked the traveling basics, asked for subagent reimagination, preferred a
circular path, then explicitly requested flexible paper deformation, Astra xhigh,
open creative exploration and multiple versions. Preserved accepted-basics and
circular-baseline source/video copies in this directory. The circular iteration
was rendered and successfully played in QuickTime from 0.39 to 9 seconds, with
the midpoint inspected. Coordinator relayed Brian's existing-player authorization
and prior visual check; no player blocker remains.

Explicit Astra xhigh subagent `/root/paper_leaf_exploration` supplied three art
directions. Parent implemented and rendered A Sail and spill, B Loose-page tumble,
and C Fold and release in `.scratch/leaf-animation/paper-exploration.blend`, with
`paper-A.mp4`, `paper-B.mp4`, `paper-C.mp4` beside it. See paper-exploration.md.
Each is 216 frames, 24 fps, 640 square. Prior default motion files and sprig remain
intact. No shared UI edits by subagent or skins task.

Read coordinator's overnight-decisions.md. Continue artifact preparation and
route decisions centrally; no new questions issued to Brian this batch. The
three art studies await comparative feedback, not application integration.

All three exported MP4s opened and advanced to their nine-second endpoint in
QuickTime. Inspected deformed poses at A4.7s/B2.7s/C3.4s. C deliberately loses
much of the leaf silhouette during its narrow fold; A retains more recognition.
This verifies exported playback, not repeated seam/actual-size/platform acceptance.
`git diff --check` passed; no runtime suites required or claimed for these
isolated art studies. Source and exports ready for Brian's next visual iteration.
