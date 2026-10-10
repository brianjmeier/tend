import type { ReactNode } from "react"
import type { BoardShape } from "../../../boards/src/board-geometry"

type PaintLayer = { readonly kind: "page"; readonly shape: Extract<BoardShape, { kind: "html" }> } | { readonly kind: "ink"; readonly shapes: readonly BoardShape[] }

export const drawingLayers = (shapes: readonly BoardShape[]): PaintLayer[] => {
  const layers: PaintLayer[] = []
  let ink: BoardShape[] = []
  for (const shape of shapes) {
    if (shape.kind === "html") {
      if (ink.length > 0) layers.push({ kind: "ink", shapes: ink })
      ink = []
      layers.push({ kind: "page", shape })
    } else ink.push(shape)
  }
  if (ink.length > 0) layers.push({ kind: "ink", shapes: ink })
  return layers
}

export function DrawingLayer({ box, children }: { readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }; readonly children: ReactNode }) {
  return <foreignObject data-board-drawing-layer="" x={box.x} y={box.y} width={box.w} height={box.h} className="pointer-events-none overflow-visible">
    <div className="relative size-full overflow-visible" style={{ pointerEvents: "none", zIndex: 1 }}>
      <svg viewBox="0 0 1 1" className="absolute block size-px overflow-visible" style={{ left: -box.x, top: -box.y, pointerEvents: "auto" }}>{children}</svg>
    </div>
  </foreignObject>
}
