# Tendy animation sprite set · 30 frames a second

The sprite bundle is in `bundle/`, kept out of the app until Tendy ships: one base recoloured
into eight scarves, each with Quiet, Attentive, Working and Presenting. Each has
29 to 39 timed frames, for 1136 logical frames across eight colours. These are artwork and portable presentation metadata; application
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

ImageGen drew the source art under `assets/v2/`; `assets/base/tendy-source.png`
is that art registered, and it holds still only as well as separate drawings can.

```
python3 -B smooth-base.py --source assets/base/tendy-source.png --output assets/base/tendy-base.png
python3 -B build-editions.py
python3 -B verify-assets.py --output pixel-checks.json
python3 -B measure-motion.py assets/base/tendy-base.png --budget
PLAYWRIGHT_CORE=<path> python3 -B measure-displayed.py --out <dir> --budget
```

`measure-displayed.py` plays the app's own route in WebKit and Chromium at Retina scale and reads the screen: one drawing in every cell must not change, every moving frame must stay up the same number of refreshes, and planted feet must hold.

`smooth-base.py` redraws each pose as one master drawing warped by a motion field
that is smoothed over time, with the feet planted. The Presenting arm is one drawing
rotated about the shoulder, and the Quiet blink is laid over the eyes.
`build-editions.py` writes every atlas and the manifest, reading each colour from
`dioxus/crates/tend-app/tailwind.css`. `verify-assets.py` fails if a token and an
atlas disagree, if anything but the scarf differs from the base, or if a pose goes
over its motion budget in `measure-motion.py`. Regenerate `preview.py` and
`proof-animations.py` afterwards. No dependency installation is needed beyond
Pillow and NumPy.

The final proof encoder checks exact millisecond timing, the manifest's decoded frames per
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
