# Original sprite export verification

Date: 2026-10-07. Scope: artwork, manifest and offline preview. No installed Tend
app, live daemon, conversation, workflow or notification was exercised.

`verify-assets.py` passes for all five RGBA atlases: declared dimensions and
hashes match, all 160 logical frame rectangles have foreground margins, all 32
canonical source rectangles retain exact RGBA bytes, and Attentive, Working and
Presenting match their pre-experiment pixel hashes in every context.

Actual in-app browser inspection loaded all 20 pose/context cards. Light and
dark captures cover the restored Quiet contexts; the dark four-pose capture
covers 16, 24, 32 and 96px viewports. Astra reviewed those captures and the
source artwork: compact Quiet, distinct silhouettes, mouthless face, green
sprout, one right scarf tail, blank Working card, and clean compositing.

Playback checks showed all three idle families looping and all five Presenting
cards completing once at held frame 7 with loop count 0. Static mode selected
frames 0/0/0/7 in every context. Scrubbing completed Presenting to 0 exposed the
correct Play accessible name and resumed from frame 0 rather than jumping to 7.
System reduced-motion handling uses the same declared static-frame path; the
host's operating-system preference was not changed during verification.

Preview code review fixed accessible Play/Pause names, actual source-column
diagnostics, resume after pagehide/pageshow and seek-on-Play after scrubbing.
Server checks allow only preview aliases and public PNG/JSON assets, and deny
source files, experimental rig routes, fonts and traversal.

Foot articulation is deferred by the user. Neither the flat-foot rig nor the
3D experiment is included in the published sprite or preview bundle. This
receipt does not satisfy TD-PRESENCE's runtime continuity, notice or native-host
accessibility gates.
