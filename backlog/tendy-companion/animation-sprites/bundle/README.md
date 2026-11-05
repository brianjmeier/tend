# Tendy animation assets

Seven transparent PNG atlases share one base and four pose families: Quiet,
Attentive, Working and Presenting. Each pose has 29 to 39 timed logical frames: moving frames last two screen refreshes, 30 a second.
The manifest owns source rectangles, timing, static frames and playback mode.

Every atlas is the base with its scarf recoloured, so only the scarf differs.
Seven wear the app's tokens: sage, lavender, ochre, rose and teal wear
`--color-station-1-mark` to `-5-mark`, berry `--color-station-7-mark`, and blue
`--color-home-mark`. `tendy-canonical.png` wears indigo, #655bda, which
has no token. Color is an association, not a role, owner, grant, status or
coverage indicator.

Quiet is the original compact seated idle with a short blink. Attentive leans
toward the composer; Working holds a blank neutral card; Presenting raises one
arm toward a notice. Quiet, Attentive and Working loop. Presenting plays once,
then holds frame 23. Reduced motion uses frames 0, 0, 0 and 23 respectively.
Cycles are 2950, 3050, 1900 and 2250ms, each a whole number of screen refreshes. Rest and final holds retain
their original durations; the extra poses fill the movement between them.

Resolve each atlas filename relative to the manifest URL, including on mobile
with a relative asset base. Source rectangles are native pixels. Convert them
with one atlas density factor `1 / pixelRatio`, then apply the chosen display
scale against the shared 240×256 viewport. Registration and pivot values are
logical viewport pixels. Do not normalize individual frames separately.

The 16, 24 and 32px markers refer to render viewport height; transparent padding
remains inside that viewport. The launcher has an independent 44px hit target.
All seven atlases are 1920×3072, with three rows per pose. The manifest's
rectangles are authoritative, including loop seam aliases.

These are presentation assets. No app component, daemon state, notification
source, conversation identity or tending control is wired by this bundle.

Portable source art, packing metadata, the offline preview and verification
evidence live in `backlog/tendy-companion/animation-sprites/`. The separate seated
foot articulation experiment is deferred there.
