/**
 * The wind-blown leaf — the ONE editable source of the loader's motion
 * (UX-10, LoaderMotion study, 2026-09-05). Three independent cycles at
 * 30 fps, each a table of keyframes: the STEM's gust (156 frames · 5.2 s —
 * two gusts, one large, one small, rests between), the BLADE's bend that
 * follows the stem three frames late (skew + a little squash), and the
 * whole leaf's DRIFT (270 frames · 9 s). The gust and the drift have
 * different periods on purpose: they never phase-lock, so the leaf never
 * reads as a pendulum. The settle (27 frames · 900 ms) is a decaying
 * overshoot from wherever the leaf is when the wait ends.
 *
 * `design-system.css` carries these tables as @keyframes (checked equal by
 * loader.test.tsx) and `build-lottie.ts` writes leaf-loader.json from them:
 * change a number here, paste `leafKeyframesCss()` into the stylesheet and
 * re-run the build — see README.md.
 */

export const LEAF_FPS = 30

/** A Lottie easing: the outgoing handle's influence (0–1) leaving the
 *  keyframe and the incoming handle's influence arriving at the next. A
 *  CSS `cubic-bezier(out, 0, 1 − in, 1)` is the same curve. */
export type Ease = { readonly out: number; readonly in: number } | "linear" | "hold"

/** Lottie's default handles (33 / 33). */
export const EASE_DEFAULT: Ease = { out: 0.33, in: 0.33 }

export type Key<V> = { readonly frame: number; readonly value: V; readonly ease?: Ease }

/** The stem's rotation about its anchor (25 % across, 90 % down the
 *  glyph), degrees; positive leans the blade into the wind. */
export const GUST_FRAMES = 156
export const GUST: readonly Key<number>[] = [
  { frame: 0, value: -4 },
  { frame: 14, value: 14, ease: { out: 0.7, in: 0.2 } },
  { frame: 25, value: -7, ease: { out: 0.4, in: 0.4 } },
  { frame: 36, value: 3 },
  { frame: 47, value: -4, ease: { out: 0.33, in: 0.6 } },
  { frame: 69, value: -3, ease: "linear" },
  { frame: 78, value: -5 },
  { frame: 94, value: 8, ease: { out: 0.7, in: 0.33 } },
  { frame: 106, value: -3 },
  { frame: 119, value: 1 },
  { frame: 131, value: -4, ease: { out: 0.33, in: 0.6 } },
  { frame: 156, value: -4, ease: "hold" },
]

/** The blade's bend about its own anchor (20 % across, 100 % down): a skew
 *  along x, degrees, and a squash of its width — both three frames behind
 *  the stem, the way a blade lags the stem it hangs from. */
export type Bend = { readonly skew: number; readonly scaleX: number }
export const BEND: readonly Key<Bend>[] = [
  { frame: 0, value: { skew: 0, scaleX: 1 } },
  { frame: 17, value: { skew: -7, scaleX: 0.96 } },
  { frame: 28, value: { skew: 3, scaleX: 1 } },
  /* 39 and 50 sit on the 28 → 97 squash (1 → 0.98), interpolated. */
  { frame: 39, value: { skew: -1, scaleX: 0.997 } },
  { frame: 50, value: { skew: 0, scaleX: 0.994 } },
  { frame: 97, value: { skew: -4, scaleX: 0.98 } },
  { frame: 109, value: { skew: 1, scaleX: 1 } },
  { frame: 156, value: { skew: 0, scaleX: 1 }, ease: "hold" },
]

/** The whole leaf's drift, px at the glyph's drawn size, ease 50 / 50. */
export const DRIFT_FRAMES = 270
export type Drift = { readonly x: number; readonly y: number }
export const DRIFT: readonly Key<Drift>[] = [
  { frame: 0, value: { x: 0, y: 0 }, ease: { out: 0.5, in: 0.5 } },
  { frame: 76, value: { x: 1.6, y: -0.8 }, ease: { out: 0.5, in: 0.5 } },
  { frame: 148, value: { x: -0.6, y: 0.5 }, ease: { out: 0.5, in: 0.5 } },
  { frame: 210, value: { x: 1, y: 0.2 }, ease: { out: 0.5, in: 0.5 } },
  { frame: 270, value: { x: 0, y: 0 }, ease: "hold" },
]

/** The settle: 27 frames (900 ms) from the pose the wait ended in to
 *  rest, overshooting and coming back smaller — as a fraction of the
 *  distance still to travel, at these points of the settle. */
export const SETTLE_FRAMES = 27
export const SETTLE_MS = Math.round((SETTLE_FRAMES / LEAF_FPS) * 1000)
export const SETTLE_OVERSHOOT: readonly { readonly at: number; readonly past: number }[] = [
  { at: 0.42, past: -0.18 },
  { at: 0.72, past: 0.06 },
  { at: 1, past: 0 },
]

/** Reduced motion: the leaf breathes — opacity 1 → 0.35 over 108 frames
 *  (3.6 s), back and forth. No spatial movement at all. */
export const BREATHE_FRAMES = 108
export const BREATHE_TO = 0.35

/** The rest pose — where the cycle starts and the settle lands. */
export const REST = { stem: GUST[0]!.value, bend: BEND[0]!.value, drift: DRIFT[0]!.value } as const

/* ——— the CSS the stylesheet carries ——— */

const pct = (frame: number, of: number): string => {
  const value = (frame / of) * 100
  return `${Number.isInteger(value) ? value : Number(value.toFixed(2))}%`
}

export const easeCss = (ease: Ease | undefined): string => {
  if (ease === "linear") return "linear"
  if (ease === "hold") return "step-end"
  const { out, in: arrive } = ease ?? EASE_DEFAULT
  return `cubic-bezier(${out}, 0, ${Number((1 - arrive).toFixed(2))}, 1)`
}

const secondsOf = (frames: number): string => `${Number((frames / LEAF_FPS).toFixed(2))}s`

const block = <V,>(keys: readonly Key<V>[], frames: number, transform: (value: V) => string): string =>
  keys
    .map(({ frame, value, ease }) => {
      const last = frame === frames
      return [
        `    ${pct(frame, frames)} {`,
        `      transform: ${transform(value)};`,
        ...(last ? [] : [`      animation-timing-function: ${easeCss(ease)};`]),
        `    }`,
      ].join("\n")
    })
    .join("\n")

/**
 * The @theme animation tokens and their @keyframes, exactly as
 * design-system.css declares them (loader.test.tsx holds the two equal).
 */
export const leafKeyframesCss = (): string =>
  [
    `  --animate-leaf-gust: tend-leaf-gust ${secondsOf(GUST_FRAMES)} infinite;`,
    `  @keyframes tend-leaf-gust {`,
    block(GUST, GUST_FRAMES, (deg) => `rotate(${deg}deg)`),
    `  }`,
    `  --animate-leaf-bend: tend-leaf-bend ${secondsOf(GUST_FRAMES)} infinite;`,
    `  @keyframes tend-leaf-bend {`,
    block(BEND, GUST_FRAMES, ({ skew, scaleX }) => `skewX(${skew}deg) scaleX(${scaleX})`),
    `  }`,
    `  --animate-leaf-drift: tend-leaf-drift ${secondsOf(DRIFT_FRAMES)} infinite;`,
    `  @keyframes tend-leaf-drift {`,
    block(DRIFT, DRIFT_FRAMES, ({ x, y }) => `translate(${x}px, ${y}px)`),
    `  }`,
    `  --animate-leaf-breathe: tend-leaf-breathe ${secondsOf(BREATHE_FRAMES)} ease-in-out infinite alternate;`,
    `  @keyframes tend-leaf-breathe {`,
    `    to {`,
    `      opacity: ${BREATHE_TO};`,
    `    }`,
    `  }`,
  ].join("\n")
