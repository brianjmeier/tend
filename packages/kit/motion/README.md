# The wind-blown leaf — motion source

Tend's one loader (UX-10, the LoaderMotion study of the 2026-09-05 design
audit) is defined **once**, as data, in `leaf-loader.ts`. Everything else is
derived from it:

| File | What it is | How it stays in sync |
| --- | --- | --- |
| `leaf-loader.ts` | The editable source: keyframe tables for the stem's gust (156 frames · 5.2 s), the blade's bend (three frames behind the stem), the whole leaf's drift (270 frames · 9 s), the settle (27 frames · 900 ms) and the reduced-motion breathe. | Edit this. |
| `../src/design-system.css` | The `@keyframes` the browser plays (`tend-leaf-gust`, `tend-leaf-bend`, `tend-leaf-drift`, `tend-leaf-breathe`). | `loader.test.tsx` fails unless the sheet contains exactly `leafKeyframesCss()`. After editing the tables, run `bun -e 'import { leafKeyframesCss } from "./packages/kit/motion/leaf-loader.ts"; console.log(leafKeyframesCss())'` and paste the block over the old one. |
| `leaf-loader.json` | The Lottie export, for anything that cannot run the CSS (a native splash, a video, a design tool). | Regenerate with `bun run packages/kit/motion/build-lottie.ts`. |
| `leaf-loader.rawr` (not committed) | The native Glaxnimate document, exported from the JSON. | `glaxnimate leaf-loader.json --export leaf-loader.rawr` whenever you need it; it is 2.6 MB of generated data, so it stays out of the tree (last committed copy: `a90c104`). |
| `../src/loader.tsx` | The React `Loader` (two SVG parts, the CSS classes), `useWait` / `Wait` (the wait's cosmetic life) and the settle (a Web Animation from the leaf's current pose). | Reads `REST`, `SETTLE_MS`, `SETTLE_OVERSHOOT` from the tables. |

## The motion, in words

- **Gust** (stem, rotate about 25 % across · 90 % down): rest at −4°, a large
  gust to +14° at frame 14, the whip-back to −7°, two smaller wobbles, calm
  by frame 47; a small gust to +8° at frame 94, two wobbles, at rest from
  frame 131 to 156. Easings are the study's Lottie handles (`out 70 / in 20`
  = `cubic-bezier(0.7, 0, 0.8, 1)`).
- **Bend** (blade, skew X + a little squash about 20 % across · 100 % down):
  the same shape three frames later — −7° / 96 % at 17, +3° at 28, −1° at
  39, 0 at 50, −4° / 98 % at 97, +1° at 109, 0 at 156.
- **Drift** (the whole leaf, px at the drawn size, `ease 50 / 50`): (0, 0) →
  (1.6, −0.8) at 76 → (−0.6, 0.5) at 148 → (1, 0.2) at 210 → (0, 0) at 270.
  270 ≠ 156 on purpose: the two cycles never phase-lock, so the leaf never
  reads as a pendulum.
- **Settle**: from whatever pose the wind left each part in, 900 ms to rest
  with a decaying overshoot (−18 % at 42 %, +6 % at 72 %). The CSS classes
  stay on through the settling render so the pose can be read; the Web
  Animation then takes over inline. No jump: verified in Chromium (the
  settle's first keyframe equals the last animated pose).
- **Reduced motion**: opacity 1 → 0.35 over 108 frames, ping-pong, nothing
  moves; no settle; the transcript's tail phrase does not rotate.
- **Static fallback**: `phase="still"` — the leaf at its rest pose.

## The Lottie export

`leaf-loader.json` is 32 × 32 units (the 24-unit glyph with 4 of air, so
the large gust's tip is never clipped) at 30 fps, **7020 frames (234 s)** —
the least common multiple of 156 and 270 — so one file holds whole cycles
of both periods without expressions (Glaxnimate, lottie-web, Skottie and
dotLottie all read plain keyframes; expression support is uneven). Layers:

1. `drift` — a null, position keyframes (× 26 cycles), seated at (4, 4).
2. `stem` — a shape layer parented to `drift`, rotation keyframes (× 45),
   anchor (6, 21.6).
3. `blade` — a shape layer parented to `stem`, anchor (4.8, 24), with the
   bend as **animated path keyframes** (× 45): each keyframe is the blade's
   bezier with `skewX(θ) scaleX(s)` applied to every vertex and tangent
   about the anchor — x' = 4.8 + s·(x − 4.8) + tan θ·(y − 24). The layer's
   own transform is still. This is deliberate: Glaxnimate's native document
   has no skew property, so a layer `sk` survives an import as nothing
   (Codex measured frame 17 with and without `sk` as byte-identical PNGs);
   geometry survives everywhere.

`leaf-loader.rawr` is the native Glaxnimate document exported from that
JSON (`glaxnimate leaf-loader.json --export leaf-loader.rawr`). It is not
committed: export it locally when you need it (or take the last committed
copy with `git show a90c104:packages/kit/motion/leaf-loader.rawr`). Verified on 2026-09-05 with the CLI renderer:
frames 8 (intermediate) and 17 (peak) of the exported document differ from
a no-bend control at the same frames, and frames 0 / 8 / 17 / 28 / 97 read
as the study's poses (see `.cache/evidence/x10-f*.png`, rendered from a
10× preview of the same file).

The glyph is lucide's leaf (ISC); the arc of the blade is two cubics.
Stroke 1.75, round caps and joins, a fixed muted grey (`#6a6a72`) — Lottie
has no `currentColor`; recolour in the player or in Glaxnimate.

**Not yet verified:** the exact visual weight of the exported stroke beside
the CSS at the kit's sizes — compare a Glaxnimate render with the harness
(`visual.html?state=kit`; the capture script under `.cache/evidence/` drives
`document.getAnimations()` to any frame).

### Editing in Glaxnimate

1. File › Open `packages/kit/motion/leaf-loader.json`.
2. The timeline shows 7020 frames; the first gust is frames 0–156, the first
   drift cycle 0–270. Markers name the large gust (14), the small gust (94)
   and the rest (131–156).
3. Select `stem` › Transform › Rotation to see the gust keyframes; `blade` ›
   the path's keyframes for the bend; `drift` › Position for the drift.
4. To change the motion, **edit `leaf-loader.ts`** rather than the JSON or
   the `.rawr`, then regenerate the JSON (and your local `.rawr`) — the JSON repeats every cycle and
   hand-edits would drift out of step with the CSS. Use Glaxnimate to
   *preview* and to export other formats (File › Export: SVG animation,
   video, TGS, dotLottie), or the CLI: `glaxnimate leaf-loader.rawr --render
   out.png --frame 17`.
5. The bend's equation is the CSS's own, so the blade leans the way the
   stem leans, a beat later, in both — no sign to guess.

### Sizes

The CSS `Loader` draws the glyph inside fixed boxes so no row shifts:
XS 14 (leaf 10) · S 20 (13) · M 30 (15) · L 44 (24). A Lottie player should
render the 24-unit composition at the same leaf sizes.
