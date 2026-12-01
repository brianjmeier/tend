export type Direction = "across" | "down"

export type Point = { readonly x: number; readonly y: number }

export type Size = { readonly width: number; readonly height: number }

export type Box = Point & Size

export type ToLay = {
  readonly direction: Direction
  readonly nodes: readonly (Size & { readonly id: string; readonly lane: string | null })[]
  readonly edges: readonly { readonly from: string; readonly to: string; readonly label: Size }[]
  readonly lanes: readonly (Size & { readonly name: string })[]
}

export type Band = Box & { readonly name: string; readonly label: Point }

export type Laid = Size & {
  readonly nodes: readonly (Box & { readonly id: string })[]
  readonly edges: readonly { readonly points: readonly Point[]; readonly label: Point | null }[]
  readonly bands: readonly Band[]
}


export const laidOut = (given: ToLay): Laid => ({ width: 0, height: 0, nodes: given.nodes.map((node) => ({ id: node.id, x: 0, y: 0, width: node.width, height: node.height })), edges: [], bands: [] })
