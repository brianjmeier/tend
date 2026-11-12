import type { Palette } from "./views"

const ATLAS_ROOT = "/tendy"
const ATLAS_WIDTH = 480
const ATLAS_HEIGHT = 1216
const CELL_WIDTH = 60
const CELL_HEIGHT = 64

type SpriteSize = "small" | "big"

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
