import { Chip } from "../../kit/src/primitives"
import type { Role, Scarf } from "./views"

const ATLAS_ROOT = "/tendy"
const ATLAS_WIDTH = 480
const ATLAS_HEIGHT = 1216
const CELL_WIDTH = 60
const CELL_HEIGHT = 64

export type SpriteSize = "small" | "mid" | "big"

const SCALE: Readonly<Record<SpriteSize, number>> = { small: 0.5, mid: 0.75, big: 1.25 }

const ATLAS: Readonly<Record<Scarf, string>> = {
  builder: "lavender",
  fixer: "ochre",
  reviewer: "rose",
  planner: "sage",
  keeper: "teal",
  home: "blue",
  garden: "indigo",
}

const CHIP_LOOK: Readonly<Record<Role, string>> = {
  builder: "!bg-station-2-wash !text-station-2-text",
  fixer: "!bg-station-3-wash !text-station-3-text",
  reviewer: "!bg-station-4-wash !text-station-4-text",
  planner: "!bg-station-1-wash !text-station-1-text",
  keeper: "!bg-station-5-wash !text-station-5-text",
}

export const atlasOf = (scarf: Scarf): string => `${ATLAS_ROOT}/tendy-${ATLAS[scarf]}.png`

export function Sprite({ scarf, size }: { readonly scarf: Scarf; readonly size: SpriteSize }) {
  const scale = SCALE[size]
  return (
    <span
      aria-hidden="true"
      data-sprite={scarf}
      className="inline-block flex-none bg-no-repeat"
      style={{
        width: CELL_WIDTH * scale,
        height: CELL_HEIGHT * scale,
        backgroundImage: `url("${atlasOf(scarf)}")`,
        backgroundSize: `${ATLAS_WIDTH * scale}px ${ATLAS_HEIGHT * scale}px`,
        backgroundPosition: "0 0",
      }}
    />
  )
}

export function RoleChip({ role }: { readonly role: Role }) {
  return <Chip className={CHIP_LOOK[role]}>{role}</Chip>
}
