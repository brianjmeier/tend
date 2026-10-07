# Original Tendy animation sprite set

The production bundle is in `packages/renderer/public/tendy/`: canonical purple
plus four approved context scarves, each with Quiet, Attentive, Working and
Presenting. These are artwork and portable presentation metadata; application
integration remains part of [TD-PRESENCE](../projects/companion-presence/spec.md).

Quiet uses the original compact idle and blink. The additional seated foot
animation is [deferred](deferred-foot-motion.md) at Brian's request. The three
other pose families retain the exact previously exported RGBA artwork.

Open [preview.html](preview.html) directly from the repository, or run
`python3 -B backlog/tendy-companion/animation-sprites/serve-preview.py --port 8890`
from its root. The server exposes only the preview and production PNG/JSON
assets on loopback. The page offers context/pose filters, light/dark/checker
surfaces, per-pose scrubbing, pause/replay and reduced-motion static frames.

ImageGen owns the source artwork. Packing uses exact registered rectangle
copies, with one whole-row density conversion for the context Quiet exports.
Source art and standing strips are retained under `assets/`; the registration
receipt is [source-frames.json](source-frames.json). No individual sprite is
stretched, recolored or repainted during packing.

From the repository root, `python3 -B backlog/tendy-companion/animation-sprites/pack-sprites.py`
rebuilds the five atlases with ImageMagick and updates their manifest hashes.
Then regenerate `preview.py` and `proof-animations.py`. The read-only
`verify-assets.py` uses Pillow to verify dimensions, hashes, all 160 logical
frame bounds, canonical source pixel copies, loop aliases and unchanged
standing-pose pixels. No dependency installation is needed in the authoring
environment used for this export.

Browser evidence covers actual compositing and playback. Presenting plays once
and holds its final frame; the other poses loop. Reduced motion selects the
declared static poses. The 16/24/32px render viewports and 44px launcher target
remain distinct. Context color never represents an owner, role, grant or state.

The visual export does not complete TENDY-04's runtime identity, source-notice,
conversation continuity or host accessibility gates. Personal motion-reference
videos and rejected experimental rigs are not shipped in the production bundle.
