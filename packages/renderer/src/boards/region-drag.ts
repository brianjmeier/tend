import type { BoardPoint } from "../../../boards/src/board-geometry"

export type RegionDrag = { readonly direction: "pending" | "sideways"; readonly start: BoardPoint; readonly last: BoardPoint }
export type RegionDragStep = { readonly kind: "waiting" } | { readonly kind: "board" } | { readonly kind: "scroll"; readonly drag: RegionDrag; readonly dx: number; readonly dy: number }

export const dragRegion = (drag: RegionDrag, at: BoardPoint): RegionDragStep => {
  const dx = at.x - drag.start.x, dy = at.y - drag.start.y
  if (drag.direction === "pending" && Math.hypot(dx, dy) < 4) return { kind: "waiting" }
  if (drag.direction === "pending" && Math.abs(dy) > Math.abs(dx)) return { kind: "board" }
  return { kind: "scroll", drag: { direction: "sideways", start: drag.start, last: at }, dx: drag.last.x - at.x, dy: at.y - drag.last.y }
}
