import { Chip } from "../../kit/src/primitives"
import type { Palette, Scarf } from "./views"

const ATLAS_ROOT = "/tendy"
const ATLAS_WIDTH = 480
const ATLAS_HEIGHT = 1216
const CELL_WIDTH = 60
const CELL_HEIGHT = 64

export type SpriteSize = "small" | "big"

const SCALE: Readonly<Record<SpriteSize, number>> = { small: 0.375, big: 1.5 }

const ATLAS: Readonly<Record<Palette, string>> = {
  "station-1": "sage",
  "station-2": "lavender",
  "station-3": "ochre",
  "station-4": "rose",
  "station-5": "teal",
  "station-6": "indigo",
  home: "blue",
}

const CHIP_LOOK: Readonly<Record<Palette, string>> = {
  "station-1": "!bg-station-1-wash !text-station-1-text",
  "station-2": "!bg-station-2-wash !text-station-2-text",
  "station-3": "!bg-station-3-wash !text-station-3-text",
  "station-4": "!bg-station-4-wash !text-station-4-text",
  "station-5": "!bg-station-5-wash !text-station-5-text",
  "station-6": "!bg-station-6-wash !text-station-6-text",
  home: "!bg-home-wash !text-home-text",
}

export function Sprite({ palette, size }: { readonly palette: Palette; readonly size: SpriteSize }) {
  const scale = SCALE[size]
  return (
    <span
      aria-hidden="true"
      data-sprite={palette}
      className="inline-block flex-none bg-no-repeat"
      style={{
        width: CELL_WIDTH * scale,
        height: CELL_HEIGHT * scale,
        backgroundImage: `url("${ATLAS_ROOT}/tendy-${ATLAS[palette]}.png")`,
        backgroundSize: `${ATLAS_WIDTH * scale}px ${ATLAS_HEIGHT * scale}px`,
        backgroundPosition: "0 0",
      }}
    />
  )
}

export function ScarfChip({ scarf }: { readonly scarf: Scarf }) {
  return <Chip className={CHIP_LOOK[scarf.palette]}>{scarf.label}</Chip>
}
