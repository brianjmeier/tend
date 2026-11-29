import type { Palette, Pose } from "../../../../packages/view/src/index"
import { POSES, SHEET } from "./sprite-poses"

export type SpriteSize = "small" | "holder" | "mini" | "mark" | "asker" | "garden" | "seated" | "big"

const SCALE: Readonly<Record<SpriteSize, number>> = { small: 0.375, holder: 0.46875, mini: 0.5, mark: 0.625, asker: 0.6875, garden: 0.875, seated: 1.03125, big: 1.5 }

const WORN = "block bg-no-repeat"

const SHEETS: Readonly<Record<Palette, { readonly sheet: string; readonly look: string }>> = {
  "role-1": { sheet: new URL("./assets/tendy-sage.png", import.meta.url).href, look: WORN },
  "role-2": { sheet: new URL("./assets/tendy-lavender.png", import.meta.url).href, look: WORN },
  "role-3": { sheet: new URL("./assets/tendy-ochre.png", import.meta.url).href, look: WORN },
  "role-4": { sheet: new URL("./assets/tendy-rose.png", import.meta.url).href, look: WORN },
  "role-5": { sheet: new URL("./assets/tendy-teal.png", import.meta.url).href, look: WORN },
  "role-6": { sheet: new URL("./assets/tendy-indigo.png", import.meta.url).href, look: WORN },
  home: { sheet: new URL("./assets/tendy-blue.png", import.meta.url).href, look: WORN },
  unlisted: { sheet: new URL("./assets/tendy-sage.png", import.meta.url).href, look: `${WORN} grayscale opacity-40` },
}

const placeOf = (cell: number): string => `${-(cell % SHEET.columns) * SHEET.cellWidth}px ${-Math.floor(cell / SHEET.columns) * SHEET.cellHeight}px`

const POSE_NAMES = Object.keys(POSES) as readonly Pose[]

type Timing = { readonly pose: Pose; readonly starts: readonly number[]; readonly cycle: number }

const timingOf = (pose: Pose): Timing => {
  const starts: number[] = []
  const cycle = POSES[pose].durationsMs.reduce((at, duration) => {
    starts.push(at)
    return at + duration
  }, 0)
  return { pose, starts, cycle }
}

const keyframesOf = ({ pose, starts, cycle }: Timing): string => {
  const { cells, playback } = POSES[pose]
  const steps = cells.map((cell, frame) => `${((starts[frame]! / cycle) * 100).toFixed(4)}% { background-position: ${placeOf(cell)}; }`)
  const held = playback === "once" ? [`100% { background-position: ${placeOf(cells.at(-1)!)}; }`] : []
  return `@keyframes tendy-${pose} { ${[...steps, ...held].join(" ")} }`
}

const playOf = ({ pose, cycle }: Timing): string =>
  `[data-plays="${pose}"] { animation: tendy-${pose} ${cycle}ms step-end ${POSES[pose].playback === "once" ? "1 forwards" : "infinite"}; }`

const TIMINGS = POSE_NAMES.map(timingOf)

export const POSE_SHEET = [
  ...TIMINGS.map(keyframesOf),
  ...TIMINGS.map(playOf),
  `@media (prefers-reduced-motion: reduce) { [data-plays] { animation: none; } }`,
].join("\n")

export function Sprite({ palette, size, pose, ahead }: { readonly palette: Palette; readonly size: SpriteSize; readonly pose: Pose; readonly ahead: number | null }) {
  const plays = ahead !== null
  const scale = SCALE[size]
  return (
    <span
      aria-hidden="true"
      data-sprite={palette}
      data-pose={pose}
      className="inline-block flex-none overflow-hidden"
      style={{ width: SHEET.cellWidth * scale, height: SHEET.cellHeight * scale }}
    >
      <span
        data-plays={plays ? pose : undefined}
        className={SHEETS[palette].look}
        style={{
          width: SHEET.cellWidth,
          height: SHEET.cellHeight,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
          backgroundImage: `url("${SHEETS[palette].sheet}")`,
          backgroundSize: `${SHEET.columns * SHEET.cellWidth}px ${SHEET.rows * SHEET.cellHeight}px`,
          backgroundPosition: placeOf(POSES[pose].cells[POSES[pose].still]!),
          animationDelay: plays ? `${-ahead}ms` : undefined,
        }}
      />
      {plays ? (
        <style href="tendy-poses" precedence="default">
          {POSE_SHEET}
        </style>
      ) : null}
    </span>
  )
}
