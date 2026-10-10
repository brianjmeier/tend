import { layoutBoardText } from "./board-layout"
import { routeBoard } from "./board-route"
import { freeBoardShape, type BoardAnchor, type BoardAttachment, type BoardElementAnchor, type BoardPlacement, type BoardPoint, type BoardRecord, type BoardShape } from "./board-geometry"

export type BoardAnchorMeasure = { id: string; part: "shape" | "from" | "to"; anchor: BoardElementAnchor; placement: BoardPlacement; gone: boolean }
export type BoardAnchorReport = { id: string; element: string; gone: boolean }

export const sameElementAnchor = (a: BoardElementAnchor, b: BoardElementAnchor): boolean => a.page === b.page && a.element === b.element

export const pageIds = (html: string): ReadonlySet<string> => {
  const visible = html.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
  const ids = new Set<string>()
  for (const tag of visible.matchAll(/<[a-z](?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    for (const attribute of tag[0].matchAll(/\s([a-z][\w:-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gi)) {
      if (attribute[1]!.toLowerCase() === "id") {
        const id = attribute[2] ?? attribute[3] ?? attribute[4]
        if (id !== undefined) ids.add(id.replace(/&quot;/g, '"').replace(/&amp;/g, "&"))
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

export const measureBoardAnchor = (board: BoardRecord, measure: BoardAnchorMeasure): BoardRecord => {
  const shape = board.shapes.find(shape => shape.id === measure.id)
  const value = shape === undefined ? undefined : boardAnchorParts(shape).find(part => part.part === measure.part)?.value
  if (shape === undefined || value?.anchor === undefined || !sameElementAnchor(value.anchor, measure.anchor)) return board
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

const detachPart = (shape: BoardShape, part: BoardAnchorMeasure["part"], board: BoardRecord): BoardShape => {
  const value = boardAnchorParts(shape).find(entry => entry.part === part)?.value
  if (value?.anchor === undefined) return shape
  const page = boardPageOrigin(board, value.anchor.page, new Set())
  const placement = value.placement
  const origin = { x: page.x + (placement?.x ?? 0), y: page.y + (placement?.y ?? 0) }
  if (part === "shape") return freeBoardShape(shape, origin)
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
  return { board: { ...board, shapes }, reports }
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
  return { ...board, shapes: board.shapes.map(shape => fitted.get(shape.id)!) }
}
