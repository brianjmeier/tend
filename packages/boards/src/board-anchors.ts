import { layoutBoardText } from "./board-layout"
import { routeBoard, routeArrow } from "./board-route"
import { settlePlaced } from "./board-place"
import { freeBoardShape, transformBoardShape, type BoardAnchor, type BoardAttachment, type BoardElementAnchor, type BoardPlacement, type BoardPoint, type BoardRecord, type BoardShape } from "./board-geometry"

export type BoardAnchorMeasure = { id: string; part: "shape" | "from" | "to"; anchor: BoardElementAnchor; placement: BoardPlacement; gone: boolean }
export type BoardPageMeasure = { id: string; part: "height"; h: number }
export type BoardMeasure = BoardAnchorMeasure | BoardPageMeasure
export type BoardAnchorReport = { id: string; element: string; gone: boolean }

export const sameElementAnchor = (a: BoardElementAnchor, b: BoardElementAnchor): boolean => a.page === b.page && a.element === b.element

const decodedEntities: Record<string, string> = { quot: "\"", apos: "'", lt: "<", gt: ">", amp: "&" }

export const decodedAttribute = (value: string): string => value.replace(/&#(\d+);|&#x([0-9a-f]+);|&(quot|apos|lt|gt|amp);/gi, (match, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
  if (dec !== undefined) return String.fromCodePoint(Number(dec))
  if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16))
  return decodedEntities[name!.toLowerCase()] ?? match
})

export const pageIds = (html: string): ReadonlySet<string> => {
  const visible = html.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
  const ids = new Set<string>()
  for (const tag of visible.matchAll(/<[a-z](?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    for (const attribute of tag[0].matchAll(/\s([a-z][\w:-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gi)) {
      if (attribute[1]!.toLowerCase() === "id") {
        const id = attribute[2] ?? attribute[3] ?? attribute[4]
        if (id !== undefined) ids.add(decodedAttribute(id))
      }
    }
  }
  return ids
}

export const boardPageOrigin = (board: BoardRecord, pageId: string, seen: ReadonlySet<string>): BoardPoint => {
  const page = board.shapes.find(shape => shape.id === pageId && shape.kind === "html")
  if (page === undefined || page.kind !== "html" || seen.has(pageId)) return { x: 0, y: 0 }
  if (page.anchor === undefined) return { x: page.x, y: page.y }
  const origin = boardPageOrigin(board, page.anchor.page, new Set([...seen, pageId]))
  const placement = page.placement
  if (placement === undefined) return { x: origin.x + page.x, y: origin.y + page.y }
  return { x: origin.x + placement.x + page.x * placement.scale, y: origin.y + placement.y + page.y * placement.scale }
}

export const boardAnchorParts = (shape: BoardShape): { part: BoardAnchorMeasure["part"]; value: BoardAttachment }[] => {
  const parts: { part: BoardAnchorMeasure["part"]; value: BoardAttachment }[] = [{ part: "shape", value: shape }]
  if (shape.kind === "arrow" || shape.kind === "line") {
    if (typeof shape.from !== "string") parts.push({ part: "from", value: shape.from })
    if (typeof shape.to !== "string") parts.push({ part: "to", value: shape.to })
  }
  return parts
}

const replacePart = (shape: BoardShape, part: BoardAnchorMeasure["part"], value: BoardShape | BoardAnchor): BoardShape => {
  if (part === "shape") {
    if (typeof value === "string" || !("kind" in value)) throw new Error("Expected a shape")
    return value
  }
  if (shape.kind !== "arrow" && shape.kind !== "line") return shape
  if (typeof value !== "string" && "kind" in value) throw new Error("Expected an endpoint")
  return part === "from" ? { ...shape, from: value } : { ...shape, to: value }
}

const measureBoardAnchor = (board: BoardRecord, measure: BoardAnchorMeasure): BoardRecord => {
  const shape = board.shapes.find(shape => shape.id === measure.id)
  const value = shape === undefined ? undefined : boardAnchorParts(shape).find(part => part.part === measure.part)?.value
  if (shape === undefined || value?.anchor === undefined || !sameElementAnchor(value.anchor, measure.anchor)) return board
  if (measure.gone) {
    const page = board.shapes.find(candidate => candidate.id === measure.anchor.page && candidate.kind === "html")
    if (page?.kind === "html" && pageIds(page.html).has(measure.anchor.element)) return board
  }
  if (!measure.gone && value.placement?.x === measure.placement.x && value.placement.y === measure.placement.y && value.placement.scale === measure.placement.scale) return board
  let next: BoardShape
  if (measure.part === "shape") next = { ...shape, placement: measure.placement, anchor: measure.anchor }
  else {
    if (shape.kind !== "arrow" && shape.kind !== "line") return board
    const point = shape[measure.part]
    if (typeof point === "string") return board
    next = replacePart(shape, measure.part, { ...point, placement: measure.placement, anchor: measure.anchor })
  }
  if (measure.gone) next = detachPart(next, measure.part, board)
  return { ...board, shapes: board.shapes.map(held => held.id === shape.id ? next : held) }
}

const measureBoardPage = (board: BoardRecord, measure: BoardPageMeasure): BoardRecord => {
  const page = board.shapes.find(shape => shape.id === measure.id)
  if (page?.kind !== "html" || page.h === measure.h) return board
  return settlePlaced({ ...board, shapes: board.shapes.map(held => held.id === page.id ? { ...page, h: measure.h } : held) }, [page.id])
}

export const measureBoard = (board: BoardRecord, measure: BoardMeasure): BoardRecord =>
  measure.part === "height" ? measureBoardPage(board, measure) : measureBoardAnchor(board, measure)

const detachPart = (shape: BoardShape, part: BoardAnchorMeasure["part"], board: BoardRecord): BoardShape => {
  const value = boardAnchorParts(shape).find(entry => entry.part === part)?.value
  if (value?.anchor === undefined) return shape
  const page = boardPageOrigin(board, value.anchor.page, new Set())
  const placement = value.placement
  const origin = { x: page.x + (placement?.x ?? 0), y: page.y + (placement?.y ?? 0) }
  if (part === "shape") return freeBoardShape(shape, origin, placement?.scale ?? 1)
  if (shape.kind !== "arrow" && shape.kind !== "line") return shape
  const endpoint = shape[part]
  if (typeof endpoint === "string") return shape
  return replacePart(shape, part, { x: origin.x + endpoint.x * (placement?.scale ?? 1), y: origin.y + endpoint.y * (placement?.scale ?? 1) })
}

export const settleBoardAnchors = (board: BoardRecord, before: BoardRecord): { board: BoardRecord; reports: BoardAnchorReport[] } => {
  const pages = new Map(board.shapes.flatMap(shape => shape.kind === "html" ? [[shape.id, pageIds(shape.html)] as const] : []))
  const oldPages = new Map(before.shapes.flatMap(shape => shape.kind === "html" ? [[shape.id, pageIds(shape.html)] as const] : []))
  const reports: BoardAnchorReport[] = []
  const shapes = board.shapes.map(shape => {
    let next = shape
    for (const { part, value } of boardAnchorParts(shape)) {
      if (value.anchor !== undefined) {
        const ids = pages.get(value.anchor.page)
        const known = oldPages.get(value.anchor.page)?.has(value.anchor.element) ?? false
        const gone = ids === undefined || (!ids.has(value.anchor.element) && (known || value.placement === undefined))
        reports.push({ id: shape.id, element: value.anchor.element, gone })
        if (gone) {
          const retainedPages = before.shapes.filter(old => old.kind === "html" && !board.shapes.some(held => held.id === old.id))
          next = detachPart(next, part, { ...board, shapes: [...board.shapes, ...retainedPages] })
        }
      }
    }
    return next
  })
  return { board: shapes.some((shape, index) => shape !== board.shapes[index]) ? { ...board, shapes } : board, reports }
}

export const projectedAnchorShape = (shape: BoardShape, board: BoardRecord): BoardShape => {
  const place = (value: { anchor: BoardElementAnchor; placement: BoardPlacement | undefined }) => {
    const page = boardPageOrigin(board, value.anchor.page, new Set())
    return { origin: { x: page.x + (value.placement?.x ?? 0), y: page.y + (value.placement?.y ?? 0) }, scale: value.placement?.scale ?? 1 }
  }
  let shown = shape
  if (shape.anchor !== undefined) {
    const pose = place({ anchor: shape.anchor, placement: shape.placement })
    shown = transformBoardShape(shape, pose.origin, pose.scale)
  }
  if ((shown.kind === "arrow" || shown.kind === "line") && (shape.kind === "arrow" || shape.kind === "line")) {
    const point = (raw: BoardAnchor, projected: BoardAnchor): BoardAnchor => {
      if (typeof raw === "string" || raw.anchor === undefined) return projected
      const pose = place({ anchor: raw.anchor, placement: raw.placement })
      return { ...raw, x: pose.origin.x + raw.x * pose.scale, y: pose.origin.y + raw.y * pose.scale }
    }
    return { ...shown, from: point(shape.from, shown.from), to: point(shape.to, shown.to) }
  }
  return shown
}

export const lineAnchorPages = (shape: Extract<BoardShape, { kind: "arrow" | "line" }>, shapes: readonly BoardShape[]): ReadonlySet<string> => new Set([shape.from, shape.to].flatMap(end => {
  const anchor = typeof end === "string" ? shapes.find(shape => shape.id === end)?.anchor : end.anchor
  return anchor === undefined ? [] : [anchor.page]
}))

export const routeAcrossAnchors = (board: BoardRecord): BoardRecord => {
  const lines = board.shapes.filter(shape => shape.kind === "arrow" && shape.route === "auto" && shape.anchor === undefined && lineAnchorPages(shape, board.shapes).size > 0)
  if (lines.length === 0) return board
  const scene = board.shapes.map(shape => projectedAnchorShape(shape, board))
  return { ...board, shapes: board.shapes.map(shape => {
    if (shape.kind !== "arrow" || !lines.some(line => line.id === shape.id)) return shape
    const pages = lineAnchorPages(shape, board.shapes)
    const shown = scene.find(candidate => candidate.id === shape.id)
    if (shown?.kind !== "arrow") return shape
    const points = routeArrow(shown, scene.filter(shape => shape.kind !== "html" || !pages.has(shape.id)))
    if (points === undefined) return shape
    return { ...shape, points }
  }) }
}

export const layoutAnchoredBoard = (board: BoardRecord): BoardRecord => {
  const groups = new Map<string, BoardShape[]>()
  for (const shape of board.shapes) {
    const key = shape.anchor === undefined ? "" : JSON.stringify(shape.anchor)
    const held = groups.get(key) ?? []
    held.push(shape)
    groups.set(key, held)
  }
  const fitted = new Map([...groups.values()].flatMap(shapes => routeBoard(layoutBoardText({ ...board, shapes })).shapes.map(shape => [shape.id, shape] as const)))
  return routeAcrossAnchors({ ...board, shapes: board.shapes.map(shape => fitted.get(shape.id)!) })
}
