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
