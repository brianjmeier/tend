import { BOARD_MAX_ID_CHARS } from "../../../boards/src/board-geometry"
import { blocking, type Obstacle } from "./occupied-space"
import type { Direction } from "./mermaid-reader"
import type { Destination, Extent } from "./mermaid-flowchart"

type Refuse = (detail: string) => never

export const BOX_GAP = 70

export const isVertical = (direction: Direction): boolean => direction === "TD" || direction === "BT"

const isFinitePlace = (...values: number[]): boolean => values.every(Number.isFinite)

export function vacantExtent<T extends Extent>(desired: T, occupied: readonly Obstacle[], direction: Direction, refuse: Refuse): T {
  const placed = { ...desired }
  for (let attempt = 0; attempt <= occupied.length; attempt++) {
    if (!isFinitePlace(placed.x, placed.y, placed.x + placed.w, placed.y + placed.h)) refuse("layout coordinates overflow.")
    const collisions = blocking(placed, occupied)
    if (collisions.length === 0) return placed
    if (isVertical(direction)) placed.y = Math.ceil(Math.max(...collisions.map(other => other.y + other.h + BOX_GAP)))
    else placed.x = Math.ceil(Math.max(...collisions.map(other => other.x + other.w + BOX_GAP)))
  }
  return refuse("no finite collision-free placement.")
}

export const reserverOver = (taken: readonly string[], refuse: Refuse): ((id: string) => string) => {
  const ids = new Set(taken)
  return (id: string) => {
    if (id.length > BOARD_MAX_ID_CHARS) refuse(`the shape ID ${id} runs past ${BOARD_MAX_ID_CHARS} characters; use a shorter namespace or node ID.`)
    if (ids.has(id)) refuse(`shape ID collision: ${id}. Choose another namespace.`)
    ids.add(id)
    return id
  }
}

export function checkDestination(destination: Destination, refuse: Refuse): void {
  const owner = "station" in destination ? destination.station : destination.session
  if ((destination.station !== undefined) === (destination.session !== undefined) ||
    typeof owner !== "string" || owner.length === 0 ||
    typeof destination.board !== "string" || destination.board.length === 0 || destination.board.length > BOARD_MAX_ID_CHARS) {
    refuse(`select exactly one station or session and a board ID of 1–${BOARD_MAX_ID_CHARS} characters.`)
  }
}
