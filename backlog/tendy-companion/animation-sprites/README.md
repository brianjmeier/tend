# Tendy animation sprite set · 24 frames per pose

The sprite bundle is in `bundle/`, kept out of the app until Tendy ships: canonical purple
plus four approved context scarves, each with Quiet, Attentive, Working and
Presenting. Each now has 24 timed frames, expanded from eight, for 480 logical
frames across the five contexts. These are artwork and portable presentation metadata; application
integration remains part of [TD-PRESENCE](../projects/companion-presence/spec.md).

Quiet uses the original compact idle and blink. The additional seated foot
animation is [deferred](deferred-foot-motion.md) at Brian's request. The four
original pose families remain; the added art supplies actual intermediate
eyelid, head, lean and arm positions. Presenting raises the arm once and holds
frame 23. The other three close their loops by aliasing the first frame.

Open [preview.html](preview.html) directly from the repository, or run
`python3 -B backlog/tendy-companion/animation-sprites/serve-preview.py --port 8890`
from its root. The server exposes only the preview and production PNG/JSON
assets on loopback. The page offers context/pose filters, light/dark/checker
surfaces, per-pose scrubbing, pause/replay and reduced-motion static frames.

ImageGen owns the source artwork and color editions. Each 24-frame source sheet
uses a six-column/four-row layout; the 8×12 runtime atlases contain three rows
per pose. Packing uses exact registered RGBA rectangle copies. A single shared
density calibration corrected an undersized six-frame Presenting source batch;
no body-part or independent-frame warp was used. Source art is retained under
`assets/v2/`, with the earlier eight-frame art kept as history. The registration
receipt is [source-frames.json](source-frames.json). No individual sprite is
recolored or repainted during packing. The chronological ordering and repair
receipt is [registration-receipt-v2.json](registration-receipt-v2.json).

From the repository root, `python3 -B backlog/tendy-companion/animation-sprites/pack-sprites.py`
rebuilds the five atlases with ImageMagick and updates their manifest hashes.
Then regenerate `preview.py` and `proof-animations.py`. The read-only
`verify-assets.py` uses Pillow to verify dimensions, hashes, all 480 logical
frame bounds, complete source pixel copies for every context, loop aliases
and preserved cycle totals. Use `--output pixel-checks.json` to save its receipt.
No dependency installation is needed in the authoring
environment used for this export.

The final proof encoder checks exact millisecond timing, 24 decoded frames per
pose and WebP loop flags. Intentional initial/final pauses use durations rather
than duplicating intermediate source art. All context editions use the same
timing and frame order.

Browser evidence covers actual compositing and playback. Presenting plays once
and holds its final frame; the other poses loop. Reduced motion selects the
declared static poses. The 16/24/32px render viewports and 44px launcher target
remain distinct. Context color never represents an owner, role, grant or state.

The visual export does not complete TENDY-04's runtime identity, source-notice,
conversation continuity or host accessibility gates. Personal motion-reference
videos and rejected experimental rigs are not shipped in the production bundle.
