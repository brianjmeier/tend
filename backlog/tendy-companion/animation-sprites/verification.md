# Sprite verification

`verify-assets.py` is the gate; `pixel-checks.json` is its receipt, with each
scarf's distance from its token and each pose's motion numbers. The sections below
are the 2026-10-08 checks on the separately drawn set, before the one-base rebuild.

# Expanded sprite export verification

Date: 2026-10-08. Status: passed for assets and the offline preview.
Scope: artwork, manifest, lossless animation proofs and the actual HTTP preview.
No installed Tend app, native host, live daemon, conversation, workflow or
notification was exercised. The host OS motion preference was not changed.

All four poses hold 29 to 39 frames in each of eight scarf colours: 1136 logical
frames per context, 480 total. All five RGBA atlases are 1920×3072 with density
1, eight columns and twelve rows. Poses start at rows 0/3/6/9; the logical
viewport remains 240×256. All four poses have newly authored intermediate
frames. Quiet retains the original compact body and paired planted feet.
Separate foot articulation remains deferred; experimental rigs are excluded.

`verify-assets.py` passes, including its even-timing gate. Declared hashes and native
dimensions match; all 480 frame rectangles have foreground margins of at least
five native pixels and fit the registered logical viewport. All 480 source
copies preserve exact RGBA bytes: 96 canonical and 96 for each color context.
Pose row spans, frame identities, durations, static frames and loop aliases
pass. [Pixel checks](pixel-checks.json) record the results; the source and
registration receipts describe the measured exports and density normalization.

`proof-animations.py` encoded the four canonical WebPs and checked their decoded
frame counts, every millisecond duration and loop flags. The original initial
and final hold durations remain intact; the middle movement is distributed
across 22 intermediate frames with integer timings and unchanged cycle totals.

| Pose | Decoded frames | Cycle | Playback | Static frame |
| --- | ---: | ---: | --- | ---: |
| Quiet | 29 | 2950ms | Loop, flag 0 | 0 |
| Attentive | 39 | 3050ms | Loop, flag 0 | 0 |
| Working | 39 | 1900ms | Loop, flag 0 | 0 |
| Presenting | 35 | 2250ms | Once, flag 1; holds 34 | 34 |

[Animation proofs](evidence/animation-proofs.json) record file hashes and the
full decoded duration arrays. The three loops' final logical frame aliases the
first source rectangle and registration. Source diagnostics report the actual
aliased row and column rather than the final frame's logical destination.

Actual HTTP preview checks on loopback port 8890 loaded all 20 pose/context
cards. All 15 Quiet, Attentive and Working cards advanced beyond one loop with
`complete=false`. All five Presenting cards completed at frame 23 with loop
count 0. Static mode selected exactly 0/0/0/23 in every context. Scrubbing held
canonical Presenting to frame 0 paused it and exposed the accessible name
“Play canonical presenting”; Play resumed frame 0 with `complete=false` and
`paused=false`, without jumping to frame 23. Static mode was checked through
the preview control; this is not a claim that the host OS preference was tested.

Current captures cover the 16, 24, 32 and 96px viewports on light and dark
surfaces: [dark poses](evidence/expanded-poses-dark.png),
[dark contexts](evidence/expanded-contexts-dark.png) and
[light contexts](evidence/expanded-contexts-light.png). Astra reviewed these
three HTTP captures and the final production atlas across all five contexts,
including Quiet 8/13, Attentive 16/17 and Presenting 10/11/16/17. No material
visual blocker remained: repairs survived palette export; no clipping or matte
was found; the original four silhouettes, mouthless cream character, green
sprout and single scarf tail remain intact. This was an asset and static visual
review, not a native runtime review.

The preview retains accessible Play/Pause names, actual source-column
reporting, resume after pagehide/pageshow and seek-on-Play after scrubbing.
Frame counts, row spans, scrub ranges and contact sheets follow the manifest.
Server checks allow only preview aliases and public PNG/JSON assets, and deny
source files, experimental rig routes, fonts and traversal. No new application
or SDK integration is included. This receipt does not satisfy TD-PRESENCE
runtime continuity, notice or native-host accessibility gates.
