import type { Palette } from "./garden"
import { POSES, SHEET, type Pose } from "./sprite-poses"

export type SpriteSize = "small" | "mini" | "mark" | "big"

const SCALE: Readonly<Record<SpriteSize, number>> = { small: 0.375, mini: 0.5, mark: 0.625, big: 1.5 }

const SHEETS: Readonly<Record<Palette, string>> = {
  "station-1": new URL("../assets/tendy-sage.png", import.meta.url).href,
  "station-2": new URL("../assets/tendy-lavender.png", import.meta.url).href,
  "station-3": new URL("../assets/tendy-ochre.png", import.meta.url).href,
  "station-4": new URL("../assets/tendy-rose.png", import.meta.url).href,
  "station-5": new URL("../assets/tendy-teal.png", import.meta.url).href,
  "station-6": new URL("../assets/tendy-indigo.png", import.meta.url).href,
  home: new URL("../assets/tendy-blue.png", import.meta.url).href,
}

const placeOf = (cell: number): string => `${-(cell % SHEET.columns) * SHEET.cellWidth}px ${-Math.floor(cell / SHEET.columns) * SHEET.cellHeight}px`

const POSE_NAMES = Object.keys(POSES) as readonly Pose[]

const cycleOf = (pose: Pose): number => POSES[pose].durationsMs.reduce((total, duration) => total + duration, 0)

const keyframesOf = (pose: Pose): string => {
  const { cells, durationsMs, playback } = POSES[pose]
  const cycle = cycleOf(pose)
  const starts = durationsMs.map((_, frame) => durationsMs.slice(0, frame).reduce((total, duration) => total + duration, 0))
  const steps = cells.map((cell, frame) => `${((starts[frame]! / cycle) * 100).toFixed(4)}% { background-position: ${placeOf(cell)}; }`)
  const held = playback === "once" ? [`100% { background-position: ${placeOf(cells.at(-1)!)}; }`] : []
  return `@keyframes tendy-${pose} { ${[...steps, ...held].join(" ")} }`
}

const playOf = (pose: Pose): string =>
  `[data-plays="${pose}"] { animation: tendy-${pose} ${cycleOf(pose)}ms step-end ${POSES[pose].playback === "once" ? "1 forwards" : "infinite"}; }`

export const POSE_SHEET = [
  ...POSE_NAMES.map(keyframesOf),
  ...POSE_NAMES.map(playOf),
  `@media (prefers-reduced-motion: reduce) { [data-plays] { animation: none; } }`,
].join("\n")

type Drawn = { readonly palette: Palette; readonly size: SpriteSize; readonly pose: Pose }

function Cells({ palette, size, pose, ahead }: Drawn & { readonly ahead: number | null }) {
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
        data-plays={ahead === null ? undefined : pose}
        className="block bg-no-repeat"
        style={{
          width: SHEET.cellWidth,
          height: SHEET.cellHeight,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
          backgroundImage: `url("${SHEETS[palette]}")`,
          backgroundSize: `${SHEET.columns * SHEET.cellWidth}px ${SHEET.rows * SHEET.cellHeight}px`,
          backgroundPosition: placeOf(POSES[pose].cells[POSES[pose].still]!),
          animationDelay: ahead === null ? undefined : `${-ahead}ms`,
        }}
      />
      {ahead === null ? null : (
        <style href="tendy-poses" precedence="default">
          {POSE_SHEET}
        </style>
      )}
    </span>
  )
}

export const Sprite = (drawn: Drawn) => <Cells {...drawn} ahead={null} />

export const PlayingSprite = (drawn: Drawn & { readonly ahead: number }) => <Cells {...drawn} />
