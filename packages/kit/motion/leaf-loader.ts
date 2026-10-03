
export const LEAF_FPS = 30

export type Ease = { readonly out: number; readonly in: number } | "linear" | "hold"

export const EASE_DEFAULT: Ease = { out: 0.33, in: 0.33 }

export type Key<V> = { readonly frame: number; readonly value: V; readonly ease?: Ease }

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

export type Bend = { readonly skew: number; readonly scaleX: number }
export const BEND: readonly Key<Bend>[] = [
  { frame: 0, value: { skew: 0, scaleX: 1 } },
  { frame: 17, value: { skew: -7, scaleX: 0.96 } },
  { frame: 28, value: { skew: 3, scaleX: 1 } },
  { frame: 39, value: { skew: -1, scaleX: 0.997 } },
  { frame: 50, value: { skew: 0, scaleX: 0.994 } },
  { frame: 97, value: { skew: -4, scaleX: 0.98 } },
  { frame: 109, value: { skew: 1, scaleX: 1 } },
  { frame: 156, value: { skew: 0, scaleX: 1 }, ease: "hold" },
]

export const DRIFT_FRAMES = 270
export type Drift = { readonly x: number; readonly y: number }
export const DRIFT: readonly Key<Drift>[] = [
  { frame: 0, value: { x: 0, y: 0 }, ease: { out: 0.5, in: 0.5 } },
  { frame: 76, value: { x: 1.6, y: -0.8 }, ease: { out: 0.5, in: 0.5 } },
  { frame: 148, value: { x: -0.6, y: 0.5 }, ease: { out: 0.5, in: 0.5 } },
  { frame: 210, value: { x: 1, y: 0.2 }, ease: { out: 0.5, in: 0.5 } },
  { frame: 270, value: { x: 0, y: 0 }, ease: "hold" },
]

export const SETTLE_FRAMES = 27
export const SETTLE_MS = Math.round((SETTLE_FRAMES / LEAF_FPS) * 1000)
export const SETTLE_OVERSHOOT: readonly { readonly at: number; readonly past: number }[] = [
  { at: 0.42, past: -0.18 },
  { at: 0.72, past: 0.06 },
  { at: 1, past: 0 },
]

export const BREATHE_FRAMES = 108
export const BREATHE_TO = 0.35

export const REST = { stem: GUST[0]!.value, bend: BEND[0]!.value, drift: DRIFT[0]!.value } as const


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
