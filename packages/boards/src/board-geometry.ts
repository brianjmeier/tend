import { expectKeys, type Refuse } from "../../protocol/src/decode"
import { isIsoStamp } from "../../protocol/src/wire-vocabulary"
import { cloneBoardComment, decodeBoardComments, type BoardComment } from "./board-comments"
import { holderOfTarget } from "./board-holder"
import { decodeBoardPlace, type BoardPlace } from "./board-place"


export type BoardPoint = { x: number; y: number }

export type BoardElementAnchor = { page: string; element: string }

export type BoardPlacement = BoardPoint & { scale: number }

export type BoardAttachment =
  | { anchor?: never; placement?: never }
  | { anchor: BoardElementAnchor; placement?: never }
  | { anchor: BoardElementAnchor; placement: BoardPlacement }

export type BoardAnchor = (BoardPoint & BoardAttachment) | string

export type BoardTarget =
  | { session: string; station?: never; board: string; shape?: string }
  | { station: string; session?: never; board: string; shape?: string }

export type BoardLink = { session: string; to?: never } | { to: BoardTarget; session?: never }

export const sameTarget = (a: BoardTarget, b: BoardTarget): boolean =>
  a.session === b.session && a.station === b.station && a.board === b.board && a.shape === b.shape

export const sameBoardLink = (a: BoardLink | undefined, b: BoardLink | undefined): boolean => {
  if (a === undefined || b === undefined) return a === b
  if (a.to === undefined || b.to === undefined) return a.session === b.session
  return sameTarget(a.to, b.to)
}

export type BoardLinkOp = { op: "link"; id: string; session: string } | { op: "link"; id: string; to: BoardTarget }

export const linkOf = (op: BoardLinkOp): BoardLink => ("to" in op ? { to: op.to } : { session: op.session })

export const linkOp = (id: string, link: BoardLink): BoardLinkOp =>
  link.to === undefined ? { op: "link", id, session: link.session } : { op: "link", id, to: link.to }

export const linkedSession = (link: BoardLink | undefined): string | null =>
  link === undefined || link.session === undefined ? null : link.session

export const linkedBoard = (link: BoardLink | undefined): BoardTarget | null =>
  link === undefined || link.to === undefined ? null : link.to

const boardTargetWords = (to: BoardTarget): string => {
  if (to.shape === undefined) return `board ${to.board}`
  return `board ${to.board} shape ${to.shape}`
}

export const boardTargetHolderWords = (to: BoardTarget): string => {
  if (to.session === undefined) return `station ${to.station}`
  return `session ${to.session}`
}

export type LinkVoice = {
  readonly session: (session: string) => string
  readonly board: (to: BoardTarget) => string
}

export const linkWords = (link: BoardLink, voice: LinkVoice): string =>
  link.to === undefined ? voice.session(link.session) : voice.board(link.to)

const SAID: LinkVoice = {
  session: (session) => `session ${session}`,
  board: (to) => `${boardTargetWords(to)} on ${boardTargetHolderWords(to)}`,
}

export const LINK_VOICES = {
  said: SAID,
  quoted: { ...SAID, session: (session) => `session "${session}"` },
  brief: { session: (session) => session, board: boardTargetWords },
} as const satisfies Record<string, LinkVoice>

export const boardLinkWords = (link: BoardLink): string => `linked to ${linkWords(link, LINK_VOICES.said)}`

export const cloneBoardLink = (link: BoardLink): BoardLink =>
  link.to === undefined ? { session: link.session } : { to: cloneBoardTarget(link.to) }

const cloneBoardTarget = (to: BoardTarget): BoardTarget => ({
  ...holderOfTarget(to),
  board: to.board,
  ...(to.shape === undefined ? {} : { shape: to.shape }),
}) as BoardTarget

export const BOARD_COLORS = Object.freeze([
  "ink",
  "accent",
  "green",
  "amber",
  "brick",
  "muted",
] as const)
export type BoardColor = (typeof BOARD_COLORS)[number]

export const BOARD_TEXT_SIZES = Object.freeze(["s", "m", "l"] as const)
export type BoardTextSize = (typeof BOARD_TEXT_SIZES)[number]

export const BOARD_CORNERS = Object.freeze(["round", "square"] as const)
export type BoardCorners = (typeof BOARD_CORNERS)[number]

export const BOARD_FILLS = Object.freeze(["none", "wash"] as const)
export type BoardFill = (typeof BOARD_FILLS)[number]

export const BOARD_ARROW_ROUTES = Object.freeze(["auto", "hand"] as const)
export type BoardArrowRoute = (typeof BOARD_ARROW_ROUTES)[number]

export const BOARD_LINE_HEADS = Object.freeze(["none", "arrow", "triangle", "diamond", "filled-diamond"] as const)
export type BoardLineHead = (typeof BOARD_LINE_HEADS)[number]

export const BOARD_HEAD_SIZE: Readonly<Record<Exclude<BoardLineHead, "none">, { readonly length: number; readonly wing: number }>> = Object.freeze({
  arrow: { length: 9, wing: 4 },
  triangle: { length: 12, wing: 5 },
  diamond: { length: 16, wing: 5 },
  "filled-diamond": { length: 16, wing: 5 },
})

export const BOARD_LINE_HEAD_DEFAULT: Readonly<Record<"arrow" | "line", BoardLineHead>> = Object.freeze({
  arrow: "arrow",
  line: "none",
})

export type BoardLineEnds = {
  fromHead?: BoardLineHead
  toHead?: BoardLineHead
  dash?: true
  labelBeside?: true
}

export type BoardFileSource = {
  machine: string
  root: string
  path: string
}

export type BoardFileRange = { from: number; to: number }

type ShapeBase = { id: string; link?: BoardLink; color?: BoardColor; group?: string; drawnBy?: string }

type ShapeData =
  | (ShapeBase & {
      kind: "html"
      x: number
      y: number
      w: number
      h: number
      place?: BoardPlace
      html: string
    })
  | (ShapeBase & {
      kind: "rect"
      x: number
      y: number
      w: number
      h: number
      place?: BoardPlace
      text?: string
      corners?: BoardCorners
      fill?: BoardFill
    })
  | (ShapeBase & {
      kind: "ellipse" | "diamond"
      x: number
      y: number
      w: number
      h: number
      place?: BoardPlace
      text?: string
    })
  | (ShapeBase & {
      kind: "text"
      x: number
      y: number
      text: string
      wrapWidth?: number
      size?: BoardTextSize
      bold?: boolean
    })
  | (ShapeBase & {
      kind: "arrow"
      from: BoardAnchor
      to: BoardAnchor
      points?: BoardPoint[]
      route?: BoardArrowRoute
      text?: string
    } & BoardLineEnds)
  | (ShapeBase & {
      kind: "line"
      from: BoardAnchor
      to: BoardAnchor
      text?: string
    } & BoardLineEnds)
  | (ShapeBase & {
      kind: "path"
      points: BoardPoint[]
      width?: number
    })
  | (ShapeBase & {
      kind: "file"
      x: number
      y: number
      w: number
      h: number
      place?: BoardPlace
      source: BoardFileSource
      range?: BoardFileRange
      revision?: string
    })
  | (ShapeBase & {
      kind: "mermaid"
      color?: never
      x: number
      y: number
      w: number
      h: number
      place?: BoardPlace
      source: string
    })

export type BoardShape = ShapeData & BoardAttachment

export const boardBoxShape = (shape: Omit<Extract<ShapeData, { kind: "ellipse" | "diamond" }>, "kind"> & { kind: "rect" | "ellipse" | "diamond" }): Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }> => {
  switch (shape.kind) {
    case "rect": return { ...shape, kind: "rect" }
    case "ellipse": return { ...shape, kind: "ellipse" }
    case "diamond": return { ...shape, kind: "diamond" }
  }
}

export const boardLineShape = (shape: Omit<Extract<ShapeData, { kind: "line" }>, "kind"> & { kind: "arrow" | "line" }): Extract<BoardShape, { kind: "arrow" | "line" }> => {
  if (shape.kind === "arrow") return { ...shape, kind: "arrow" }
  return { ...shape, kind: "line" }
}

export type BoardShapeKind = BoardShape["kind"]

export const BOARD_MAX_CARD_CHARS = 512

export const BOARD_MAX_MERMAID_CHARS = 50_000

export const BOARD_PATH_WIDTH_DEFAULT = 1.25
export const BOARD_PATH_WIDTH_MAX = 8

export const smoothBoardPoints = (points: readonly BoardPoint[]): BoardPoint[] => {
  if (points.length < 3) return [...points]
  let rounded = [...points]
  for (let pass = 0; pass < 2; pass += 1) {
    const next: BoardPoint[] = [rounded[0]!]
    for (let index = 1; index < rounded.length; index += 1) {
      const before = rounded[index - 1]!
      const after = rounded[index]!
      next.push(
        { x: before.x * 0.75 + after.x * 0.25, y: before.y * 0.75 + after.y * 0.25 },
        { x: before.x * 0.25 + after.x * 0.75, y: before.y * 0.25 + after.y * 0.75 },
      )
    }
    next.push(rounded[rounded.length - 1]!)
    rounded = next
  }
  if (rounded.length <= BOARD_MAX_PATH_POINTS) return rounded
  const step = (rounded.length - 1) / (BOARD_MAX_PATH_POINTS - 1)
  return Array.from({ length: BOARD_MAX_PATH_POINTS }, (_, index) => rounded[Math.round(index * step)]!)
}

export const BOARD_ROUTE_CORNER_PX = 12

const ROUTE_CORNER_SAMPLES = 4

const pathWithin = (points: BoardPoint[]): BoardPoint[] => {
  if (points.length <= BOARD_MAX_PATH_POINTS) return points
  const step = (points.length - 1) / (BOARD_MAX_PATH_POINTS - 1)
  return Array.from({ length: BOARD_MAX_PATH_POINTS }, (_, index) => points[Math.round(index * step)]!)
}

export const roundCorners = (
  points: readonly BoardPoint[],
  radius = BOARD_ROUTE_CORNER_PX,
  straight: { readonly start: number; readonly end: number } = { start: 0, end: 0 },
): BoardPoint[] => {
  if (points.length < 3) return [...points]
  const rounded: BoardPoint[] = [{ x: points[0]!.x, y: points[0]!.y }]
  for (let index = 1; index < points.length - 1; index += 1) {
    const before = points[index - 1]!
    const corner = points[index]!
    const after = points[index + 1]!
    const inLength = Math.hypot(corner.x - before.x, corner.y - before.y)
    const outLength = Math.hypot(after.x - corner.x, after.y - corner.y)
    let arc = Math.min(radius, inLength / 2, outLength / 2)
    if (index === 1 && straight.start > 0) arc = Math.max(0, Math.min(arc, inLength - straight.start))
    if (index === points.length - 2 && straight.end > 0) arc = Math.max(0, Math.min(arc, outLength - straight.end))
    if (!(arc > 0)) {
      rounded.push({ x: corner.x, y: corner.y })
      continue
    }
    const start = {
      x: corner.x + ((before.x - corner.x) * arc) / inLength,
      y: corner.y + ((before.y - corner.y) * arc) / inLength,
    }
    const end = {
      x: corner.x + ((after.x - corner.x) * arc) / outLength,
      y: corner.y + ((after.y - corner.y) * arc) / outLength,
    }
    for (let sample = 0; sample <= ROUTE_CORNER_SAMPLES; sample += 1) {
      const t = sample / ROUTE_CORNER_SAMPLES
      const u = 1 - t
      rounded.push({
        x: u * u * start.x + 2 * u * t * corner.x + t * t * end.x,
        y: u * u * start.y + 2 * u * t * corner.y + t * t * end.y,
      })
    }
  }
  const last = points[points.length - 1]!
  rounded.push({ x: last.x, y: last.y })
  return pathWithin(rounded)
}

export const renderedArrowRoute = (
  shape: Extract<BoardShape, { kind: "arrow" | "line" }>,
  from: BoardPoint,
  to: BoardPoint,
): BoardPoint[] => {
  const points = shape.kind === "arrow" ? shape.points : undefined
  if (points === undefined || points.length === 0) return [from, to]
  const whole = [from, ...points, to]
  if (!(shape.kind === "arrow" && shape.route === "auto")) return smoothBoardPoints(whole)
  const reach = (head: BoardLineHead | undefined, today: BoardLineHead): number =>
    head === undefined || head === today || head === "none" ? 0 : BOARD_HEAD_SIZE[head].length
  return roundCorners(whole, BOARD_ROUTE_CORNER_PX, { start: reach(shape.fromHead, "none"), end: reach(shape.toHead, "arrow") })
}

export const routeLength = (route: readonly BoardPoint[]): number => {
  let total = 0
  for (let index = 1; index < route.length; index += 1) {
    total += Math.hypot(route[index]!.x - route[index - 1]!.x, route[index]!.y - route[index - 1]!.y)
  }
  return total
}

export const routeMidpoint = (route: readonly BoardPoint[]): BoardPoint => {
  if (route.length === 0) return { x: 0, y: 0 }
  if (route.length === 1) return { x: route[0]!.x, y: route[0]!.y }
  let remaining = routeLength(route) / 2
  for (let index = 1; index < route.length; index += 1) {
    const before = route[index - 1]!
    const after = route[index]!
    const leg = Math.hypot(after.x - before.x, after.y - before.y)
    if (leg >= remaining) {
      const t = leg === 0 ? 0 : remaining / leg
      return { x: before.x + (after.x - before.x) * t, y: before.y + (after.y - before.y) * t }
    }
    remaining -= leg
  }
  const last = route[route.length - 1]!
  return { x: last.x, y: last.y }
}


const SEGMENT_EPS = 1e-6

export const segmentEntersRect = (a: BoardPoint, b: BoardPoint, rect: { x0: number; y0: number; x1: number; y1: number }): boolean => {
  let near = 0
  let far = 1
  const slab = (delta: number, from: number, low: number, high: number): boolean => {
    if (Math.abs(delta) < SEGMENT_EPS) return from > low + SEGMENT_EPS && from < high - SEGMENT_EPS
    const t0 = (low - from) / delta
    const t1 = (high - from) / delta
    near = Math.max(near, Math.min(t0, t1))
    far = Math.min(far, Math.max(t0, t1))
    return true
  }
  if (!slab(b.x - a.x, a.x, rect.x0, rect.x1)) return false
  if (!slab(b.y - a.y, a.y, rect.y0, rect.y1)) return false
  return far - near > SEGMENT_EPS
}

export const segmentsCross = (a: BoardPoint, b: BoardPoint, c: BoardPoint, d: BoardPoint): boolean => {
  const side = (p: BoardPoint, q: BoardPoint, r: BoardPoint): number =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  const d1 = side(a, b, c)
  const d2 = side(a, b, d)
  const d3 = side(c, d, a)
  const d4 = side(c, d, b)
  return (
    ((d1 > SEGMENT_EPS && d2 < -SEGMENT_EPS) || (d1 < -SEGMENT_EPS && d2 > SEGMENT_EPS)) &&
    ((d3 > SEGMENT_EPS && d4 < -SEGMENT_EPS) || (d3 < -SEGMENT_EPS && d4 > SEGMENT_EPS))
  )
}


export type BoardLineShape = Extract<BoardShape, { kind: "arrow" | "line" }>
export type BoardArrowEnds = { from: BoardPoint; to: BoardPoint }
type Place = { center: BoardPoint; box?: { x: number; y: number; w: number; h: number }; kind?: "rect" | "ellipse" | "diamond" | "file" | "html" | "mermaid" }

const centroid = (points: readonly BoardPoint[]): BoardPoint => {
  if (points.length === 0) return { x: 0, y: 0 }
  const sum = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), { x: 0, y: 0 })
  return { x: sum.x / points.length, y: sum.y / points.length }
}

const placeOf = (shape: BoardShape, byId: ReadonlyMap<string, BoardShape>): Place | undefined => {
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
    case "html":
    case "file":
    case "mermaid":
      return {
        center: { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 },
        box: { x: shape.x, y: shape.y, w: shape.w, h: shape.h },
        kind: shape.kind,
      }
    case "text":
      return { center: { x: shape.x, y: shape.y } }
    case "path":
      return { center: centroid(shape.points) }
    case "arrow":
    case "line": {
      const from = pointOf(shape.from, byId, shape.id)
      const to = pointOf(shape.to, byId, shape.id)
      if (from === undefined || to === undefined) return undefined
      return { center: routeMidpoint(renderedArrowRoute(shape, from, to)) }
    }
  }
}

const pointOf = (anchor: BoardAnchor, byId: ReadonlyMap<string, BoardShape>, self?: string): BoardPoint | undefined => {
  if (typeof anchor !== "string") return anchor
  if (anchor === self) return undefined
  const shape = byId.get(anchor)
  return shape === undefined ? undefined : placeOf(shape, byId)?.center
}

const edgeToward = (place: Place, toward: BoardPoint): BoardPoint => {
  const { center, box } = place
  if (box === undefined || box.w <= 0 || box.h <= 0) return center
  const dx = toward.x - center.x
  const dy = toward.y - center.y
  if (dx === 0 && dy === 0) return center
  const rx = box.w / 2
  const ry = box.h / 2
  if (place.kind === "ellipse") {
    const t = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry))
    return { x: center.x + dx * t, y: center.y + dy * t }
  }
  if (place.kind === "diamond") {
    const t = 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry)
    return { x: center.x + dx * Math.min(t, 1), y: center.y + dy * Math.min(t, 1) }
  }
  const tx = dx === 0 ? Number.POSITIVE_INFINITY : rx / Math.abs(dx)
  const ty = dy === 0 ? Number.POSITIVE_INFINITY : ry / Math.abs(dy)
  const t = Math.min(tx, ty, 1)
  return { x: center.x + dx * t, y: center.y + dy * t }
}

export const boardArrowEnds = (shape: BoardLineShape, byId: ReadonlyMap<string, BoardShape>): BoardArrowEnds | undefined => {
  const resolve = (anchor: BoardAnchor): Place | undefined => {
    if (typeof anchor !== "string") return { center: anchor }
    if (anchor === shape.id) return undefined
    const target = byId.get(anchor)
    return target === undefined ? undefined : placeOf(target, byId)
  }
  const from = resolve(shape.from)
  const to = resolve(shape.to)
  if (from === undefined || to === undefined) return undefined
  const route = shape.kind === "arrow" ? (shape.points ?? []) : []
  return { from: edgeToward(from, route[0] ?? to.center), to: edgeToward(to, route.at(-1) ?? from.center) }
}

export const boardArrowRoute = (shape: BoardLineShape, byId: ReadonlyMap<string, BoardShape>): BoardPoint[] | undefined => {
  const ends = boardArrowEnds(shape, byId)
  return ends === undefined ? undefined : renderedArrowRoute(shape, ends.from, ends.to)
}

export const BOARD_SHAPE_KINDS = Object.freeze([
  "rect",
  "ellipse",
  "diamond",
  "text",
  "arrow",
  "line",
  "path",
  "file",
  "html",
  "mermaid",
] as const)

export const isBoxKind = (kind: string): kind is "rect" | "ellipse" | "diamond" =>
  kind === "rect" || kind === "ellipse" || kind === "diamond"
export const isFramedKind = (kind: string): kind is "rect" | "ellipse" | "diamond" | "mermaid" =>
  isBoxKind(kind) || kind === "mermaid"
export const isBoundedShape = (shape: BoardShape): shape is Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" | "file" | "html" | "mermaid" }> =>
  isFramedKind(shape.kind) || shape.kind === "file" || shape.kind === "html"
export const isLineKind = (kind: string): kind is "arrow" | "line" =>
  kind === "arrow" || kind === "line"

export type BoardRecord = {
  name?: string
  revision: number
  shapes: BoardShape[]
  selection?: string[]
  selectedBy?: BoardSelector
  comments?: BoardComment[]
}

export type BoardSelector = "user" | { session: string } | { station: string }

export type BoardsRecord = Record<string, BoardRecord>

export type ClosedBoardRecord = { name?: string; closedAt: string }

export type ClosedBoardsRecord = Record<string, ClosedBoardRecord>

export const BOARDS_MAX_PER_SESSION = 64
export const BOARDS_MAX_PER_STATION = 64
export const BOARDS_MAX_BYTES_PER_SESSION = 2 * 1024 * 1024
export const BOARDS_MAX_BYTES_PER_STATION = 16 * 1024 * 1024
export const BOARD_MAX_SHAPES = 2000
export const BOARD_MAX_PATH_POINTS = 2_000
export const BOARD_MAX_HTML_CHARS = 131_072
export const BOARD_MAX_TEXT_CHARS = 2_000
export const BOARD_MAX_NAME_CHARS = 80
export const BOARD_MAX_ID_CHARS = 64
export const BOARD_MAX_BYTES = 1024 * 1024
export const BOARD_MAX_OPS_PER_PATCH = 200

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export { expectKeys, type Refuse }

const expectFinite = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    refuse(`${where} must be a finite number`)
  }
  return value
}

const expectId = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string" || value.length === 0) {
    refuse(`${where} must be a non-empty string`)
  }
  if (value.length > BOARD_MAX_ID_CHARS) {
    refuse(`${where} must be at most ${BOARD_MAX_ID_CHARS} characters`)
  }
  return value
}

export const expectText = (
  value: unknown,
  where: string,
  limit: number,
  refuse: Refuse,
): string => {
  if (typeof value !== "string") refuse(`${where} must be a string`)
  if (value.length > limit) {
    refuse(`${where} must be at most ${limit} characters`)
  }
  return value
}

export const decodeBoardPoint = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardPoint => {
  if (!isRecord(value)) refuse(`${where} must be a point`)
  expectKeys(value, ["x", "y"], [], where, refuse)
  return {
    x: expectFinite(value.x, `${where}.x`, refuse),
    y: expectFinite(value.y, `${where}.y`, refuse),
  }
}

const decodeElementAnchor = (value: unknown, where: string, refuse: Refuse): BoardElementAnchor => {
  if (!isRecord(value)) refuse(`${where} must name a page and element`)
  expectKeys(value, ["page", "element"], [], where, refuse)
  const element = expectText(value.element, `${where}.element`, 1024, refuse)
  if (element.length === 0) refuse(`${where}.element must not be empty`)
  return { page: expectId(value.page, `${where}.page`, refuse), element }
}

export const decodeBoardPlacement = (value: unknown, where: string, refuse: Refuse): BoardPlacement => {
  if (!isRecord(value)) refuse(`${where} must be a placement`)
  expectKeys(value, ["x", "y", "scale"], [], where, refuse)
  const scale = expectFinite(value.scale, `${where}.scale`, refuse)
  if (scale <= 0 || scale > 1000) refuse(`${where}.scale must be positive and at most 1000`)
  return { x: expectFinite(value.x, `${where}.x`, refuse), y: expectFinite(value.y, `${where}.y`, refuse), scale }
}

const attachmentOf = (value: Record<string, unknown>, where: string, refuse: Refuse): BoardAttachment => {
  if (!Object.hasOwn(value, "anchor")) {
    if (Object.hasOwn(value, "placement")) refuse(`${where}.placement needs an anchor`)
    return {}
  }
  const anchor = decodeElementAnchor(value.anchor, `${where}.anchor`, refuse)
  if (!Object.hasOwn(value, "placement")) return { anchor }
  return { anchor, placement: decodeBoardPlacement(value.placement, `${where}.placement`, refuse) }
}

const decodeAnchor = (value: unknown, where: string, refuse: Refuse): BoardAnchor => {
  if (typeof value === "string") return expectId(value, where, refuse)
  if (!isRecord(value)) refuse(`${where} must be a point or shape id`)
  expectKeys(value, ["x", "y"], ["anchor", "placement"], where, refuse)
  return { x: expectFinite(value.x, `${where}.x`, refuse), y: expectFinite(value.y, `${where}.y`, refuse), ...attachmentOf(value, where, refuse) }
}

export const decodeBoardTarget = (value: unknown, where: string, refuse: Refuse): BoardTarget => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const holders = ["session", "station"].filter((key) => Object.hasOwn(value, key))
  if (holders.length !== 1) refuse(`${where} names the board's holder: one of "session" or "station"`)
  const holder = holders[0] as "session" | "station"
  expectKeys(value, [holder, "board"], ["shape"], where, refuse)
  const named = expectId(value[holder], `${where}.${holder}`, refuse)
  return {
    ...(holder === "session" ? { session: named } : { station: named }),
    board: expectId(value.board, `${where}.board`, refuse),
    ...(Object.hasOwn(value, "shape") ? { shape: expectId(value.shape, `${where}.shape`, refuse) } : {}),
  } as BoardTarget
}

const decodeLink = (value: unknown, where: string, refuse: Refuse): BoardLink => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const goesToBoard = Object.hasOwn(value, "to")
  const namesSession = Object.hasOwn(value, "session")
  if (goesToBoard && namesSession) refuse(`${where} names a session or a board — "session" or "to", not both`)
  if (goesToBoard) {
    expectKeys(value, ["to"], [], where, refuse)
    return { to: decodeBoardTarget(value.to, `${where}.to`, refuse) }
  }
  if (!namesSession) refuse(`${where} names a session or a board — "session" or "to"`)
  expectKeys(value, ["session"], [], where, refuse)
  return { session: expectId(value.session, `${where}.session`, refuse) }
}

export const decodeLinkOp = (value: Record<string, unknown>, where: string, refuse: Refuse): BoardLinkOp => {
  const { op: _op, id, ...link } = value
  return linkOp(expectId(id, `${where}.id`, refuse), decodeLink(link, where, refuse))
}

export const expectOneOf = <T extends string>(
  value: unknown,
  choices: readonly T[],
  where: string,
  refuse: Refuse,
): T => {
  if (typeof value !== "string" || !(choices as readonly string[]).includes(value)) {
    refuse(`${where} must be one of ${choices.join(", ")}`)
  }
  return value as T
}

const decodeSelector = (value: unknown, where: string, refuse: Refuse): BoardSelector => {
  if (value === "user") return "user"
  if (!isRecord(value)) refuse(`${where} must be "user", {session} or {station}`)
  if (Object.hasOwn(value, "station")) {
    expectKeys(value, ["station"], [], where, refuse)
    return { station: expectId(value.station, `${where}.station`, refuse) }
  }
  expectKeys(value, ["session"], [], where, refuse)
  return { session: expectId(value.session, `${where}.session`, refuse) }
}

const expectName = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string" || value.length === 0) {
    refuse(`${where} must be a non-empty string`)
  }
  if (value.length > BOARD_MAX_CARD_CHARS) {
    refuse(`${where} must be at most ${BOARD_MAX_CARD_CHARS} characters`)
  }
  return value
}

const decodeFileSource = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardFileSource => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["machine", "root", "path"], [], where, refuse)
  return {
    machine: expectName(value.machine, `${where}.machine`, refuse),
    root: expectName(value.root, `${where}.root`, refuse),
    path: expectName(value.path, `${where}.path`, refuse),
  }
}

const decodeFileRange = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardFileRange => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["from", "to"], [], where, refuse)
  const line = (candidate: unknown, at: string): number => {
    if (typeof candidate !== "number" || !Number.isSafeInteger(candidate) || candidate < 1) {
      refuse(`${at} must be a positive integer`)
    }
    return candidate
  }
  const from = line(value.from, `${where}.from`)
  const to = line(value.to, `${where}.to`)
  if (to < from) refuse(`${where}.to must be at least ${where}.from`)
  return { from, to }
}

const LINE_END_KEYS = ["fromHead", "toHead", "dash", "labelBeside"] as const
const BASE_OPTIONAL_KEYS = ["link", "color", "group", "drawnBy", "anchor", "placement"] as const

export const mergeShapeFields = (standing: BoardShape, fields: Readonly<Record<string, unknown>>): Record<string, unknown> => {
  const merged: Record<string, unknown> = { ...standing, ...fields }
  if (merged.group === null) delete merged.group
  if (merged.place === null) delete merged.place
  if (merged.anchor === null) {
    delete merged.anchor
    delete merged.placement
  }
  if (merged.placement === null || (Object.hasOwn(fields, "anchor") && !Object.hasOwn(fields, "placement"))) delete merged.placement
  if (merged.corners === "round" || merged.kind !== "rect") delete merged.corners
  if (merged.fill === "none" || merged.kind !== "rect") delete merged.fill
  if (isLineKind(standing.kind)) {
    if (merged.fromHead === "none") delete merged.fromHead
    if (merged.toHead === BOARD_LINE_HEAD_DEFAULT[standing.kind]) delete merged.toHead
    if (merged.dash === false) delete merged.dash
  }
  return merged
}

export const decodeBoardShape = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardShape => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const kind = value.kind
  if (
    typeof kind !== "string" ||
    !(BOARD_SHAPE_KINDS as readonly string[]).includes(kind)
  ) {
    refuse(`${where}.kind must be one of ${BOARD_SHAPE_KINDS.join(", ")}`)
  }
  const base = (): ShapeBase & BoardAttachment => ({
    ...attachmentOf(value, where, refuse),
    id: expectId(value.id, `${where}.id`, refuse),
    ...(Object.hasOwn(value, "link")
      ? { link: decodeLink(value.link, `${where}.link`, refuse) }
      : {}),
    ...(Object.hasOwn(value, "color")
      ? { color: expectOneOf(value.color, BOARD_COLORS, `${where}.color`, refuse) }
      : {}),
    ...(Object.hasOwn(value, "group")
      ? { group: expectId(value.group, `${where}.group`, refuse) }
      : {}),
    ...(Object.hasOwn(value, "drawnBy")
      ? { drawnBy: expectId(value.drawnBy, `${where}.drawnBy`, refuse) }
      : {}),
  })
  const placed = (): { place?: BoardPlace } =>
    Object.hasOwn(value, "place") ? { place: decodeBoardPlace(value.place, `${where}.place`, refuse) } : {}
  const optionalText = (): { text?: string } =>
    Object.hasOwn(value, "text")
      ? {
          text: expectText(
            value.text,
            `${where}.text`,
            BOARD_MAX_TEXT_CHARS,
            refuse,
          ),
        }
      : {}
  const lineEnds = (): BoardLineEnds => {
    if (Object.hasOwn(value, "dash") && value.dash !== true) {
      refuse(`${where}.dash must be true, or absent for a solid stroke`)
    }
    if (Object.hasOwn(value, "labelBeside") && value.labelBeside !== true) {
      refuse(`${where}.labelBeside must be true, or absent for ordinary label placement`)
    }
    return {
      ...(Object.hasOwn(value, "fromHead")
        ? { fromHead: expectOneOf(value.fromHead, BOARD_LINE_HEADS, `${where}.fromHead`, refuse) }
        : {}),
      ...(Object.hasOwn(value, "toHead")
        ? { toHead: expectOneOf(value.toHead, BOARD_LINE_HEADS, `${where}.toHead`, refuse) }
        : {}),
      ...(Object.hasOwn(value, "dash") ? { dash: true as const } : {}),
      ...(Object.hasOwn(value, "labelBeside") ? { labelBeside: true as const } : {}),
    }
  }
  switch (kind as BoardShapeKind) {
    case "rect": {
      expectKeys(
        value,
        ["id", "kind", "x", "y", "w", "h"],
        ["text", "corners", "fill", "place", ...BASE_OPTIONAL_KEYS],
        where,
        refuse,
      )
      return {
        ...base(),
        ...placed(),
        kind: "rect",
        x: expectFinite(value.x, `${where}.x`, refuse),
        y: expectFinite(value.y, `${where}.y`, refuse),
        w: expectFinite(value.w, `${where}.w`, refuse),
        h: expectFinite(value.h, `${where}.h`, refuse),
        ...optionalText(),
        ...(Object.hasOwn(value, "corners")
          ? { corners: expectOneOf(value.corners, BOARD_CORNERS, `${where}.corners`, refuse) }
          : {}),
        ...(Object.hasOwn(value, "fill")
          ? { fill: expectOneOf(value.fill, BOARD_FILLS, `${where}.fill`, refuse) }
          : {}),
      }
    }
    case "ellipse":
    case "diamond": {
      expectKeys(
        value,
        ["id", "kind", "x", "y", "w", "h"],
        ["text", "place", ...BASE_OPTIONAL_KEYS],
        where,
        refuse,
      )
      return {
        ...base(),
        ...placed(),
        kind: kind as "ellipse" | "diamond",
        x: expectFinite(value.x, `${where}.x`, refuse),
        y: expectFinite(value.y, `${where}.y`, refuse),
        w: expectFinite(value.w, `${where}.w`, refuse),
        h: expectFinite(value.h, `${where}.h`, refuse),
        ...optionalText(),
      }
    }
    case "text": {
      expectKeys(
        value,
        ["id", "kind", "x", "y", "text"],
        [...BASE_OPTIONAL_KEYS, "size", "bold", "wrapWidth"],
        where,
        refuse,
      )
      if (Object.hasOwn(value, "wrapWidth") && (expectFinite(value.wrapWidth, `${where}.wrapWidth`, refuse) <= 0)) {
        refuse(`${where}.wrapWidth must be positive`)
      }
      if (Object.hasOwn(value, "bold") && typeof value.bold !== "boolean") {
        refuse(`${where}.bold must be true or false`)
      }
      return {
        ...base(),
        kind: "text",
        x: expectFinite(value.x, `${where}.x`, refuse),
        y: expectFinite(value.y, `${where}.y`, refuse),
        text: expectText(value.text, `${where}.text`, BOARD_MAX_TEXT_CHARS, refuse),
        ...(Object.hasOwn(value, "size")
          ? { size: expectOneOf(value.size, BOARD_TEXT_SIZES, `${where}.size`, refuse) }
          : {}),
        ...(Object.hasOwn(value, "bold") ? { bold: value.bold as boolean } : {}),
        ...(Object.hasOwn(value, "wrapWidth") ? { wrapWidth: value.wrapWidth as number } : {}),
      }
    }
    case "arrow": {
      expectKeys(value, ["id", "kind", "from", "to"], ["text", ...BASE_OPTIONAL_KEYS, "points", "route", ...LINE_END_KEYS], where, refuse)
      if (Object.hasOwn(value, "points") && !Array.isArray(value.points)) {
        refuse(`${where}.points must be an array`)
      }
      const points = Object.hasOwn(value, "points") ? (value.points as unknown[]) : undefined
      if (points !== undefined && points.length > BOARD_MAX_PATH_POINTS) {
        refuse(`${where}.points must hold at most ${BOARD_MAX_PATH_POINTS} points`)
      }
      return {
        ...base(),
        kind: "arrow",
        from: decodeAnchor(value.from, `${where}.from`, refuse),
        to: decodeAnchor(value.to, `${where}.to`, refuse),
        ...(points === undefined
          ? {}
          : { points: points.map((point, index) => decodeBoardPoint(point, `${where}.points[${index}]`, refuse)) }),
        ...(Object.hasOwn(value, "route")
          ? { route: expectOneOf(value.route, BOARD_ARROW_ROUTES, `${where}.route`, refuse) }
          : {}),
        ...lineEnds(),
        ...optionalText(),
      }
    }
    case "line": {
      expectKeys(value, ["id", "kind", "from", "to"], ["text", ...BASE_OPTIONAL_KEYS, ...LINE_END_KEYS], where, refuse)
      return {
        ...base(),
        kind: "line",
        from: decodeAnchor(value.from, `${where}.from`, refuse),
        to: decodeAnchor(value.to, `${where}.to`, refuse),
        ...lineEnds(),
        ...optionalText(),
      }
    }
    case "path": {
      expectKeys(value, ["id", "kind", "points"], [...BASE_OPTIONAL_KEYS, "width"], where, refuse)
      if (!Array.isArray(value.points)) refuse(`${where}.points must be an array`)
      const width = Object.hasOwn(value, "width")
        ? expectFinite(value.width, `${where}.width`, refuse)
        : undefined
      if (width !== undefined && (width <= 0 || width > BOARD_PATH_WIDTH_MAX)) {
        refuse(`${where}.width must be between 0 and ${BOARD_PATH_WIDTH_MAX}`)
      }
      if (value.points.length > BOARD_MAX_PATH_POINTS) {
        refuse(`${where}.points must hold at most ${BOARD_MAX_PATH_POINTS} points`)
      }
      return {
        ...base(),
        kind: "path",
        points: value.points.map((point: unknown, index: number) =>
          decodeBoardPoint(point, `${where}.points[${index}]`, refuse),
        ),
        ...(width === undefined ? {} : { width }),
      }
    }
    case "html": {
      expectKeys(value, ["id", "kind", "x", "y", "w", "h", "html"], [...BASE_OPTIONAL_KEYS, "place"], where, refuse)
      const w = expectFinite(value.w, `${where}.w`, refuse)
      const h = expectFinite(value.h, `${where}.h`, refuse)
      if (w <= 0 || h <= 0) refuse(`${where} HTML dimensions must be positive`)
      const page = { ...base(), ...placed(), kind: "html" as const, x: expectFinite(value.x, `${where}.x`, refuse),
        y: expectFinite(value.y, `${where}.y`, refuse), w, h }
      const html = expectText(value.html, `${where}.html`, Number.POSITIVE_INFINITY, refuse)
      if (html.length > BOARD_MAX_HTML_CHARS) {
        refuse(
          `Page ${page.id} is ${html.length} characters; a page holds ${BOARD_MAX_HTML_CHARS}. Split it at a section into two pages and link them, or embed lighter images`,
        )
      }
      return { ...page, html }
    }
    case "mermaid": {
      expectKeys(value, ["id", "kind", "x", "y", "w", "h", "source"], ["link", "group", "drawnBy", "anchor", "placement", "place"], where, refuse)
      const size = (field: "w" | "h"): number => {
        const n = expectFinite(value[field], `${where}.${field}`, refuse)
        if (n <= 0) refuse(`${where}.${field} must be above 0`)
        return n
      }
      const source = expectText(value.source, `${where}.source`, BOARD_MAX_MERMAID_CHARS, refuse)
      if (source.length === 0) refuse(`${where}.source must not be empty`)
      const { color: _refused, ...colourless } = base()
      return {
        ...colourless,
        ...placed(),
        kind: "mermaid",
        x: expectFinite(value.x, `${where}.x`, refuse),
        y: expectFinite(value.y, `${where}.y`, refuse),
        w: size("w"),
        h: size("h"),
        source,
      }
    }
    case "file": {
      expectKeys(
        value,
        ["id", "kind", "x", "y", "w", "h", "source"],
        ["range", "revision", "color", "group", "drawnBy", "anchor", "placement", "place"],
        where,
        refuse,
      )
      const ranged = Object.hasOwn(value, "range")
      if (!ranged && Object.hasOwn(value, "revision")) {
        refuse(`${where}.revision needs a range: it says whether those lines still read as they did`)
      }
      return {
        ...base(),
        ...placed(),
        kind: "file",
        x: expectFinite(value.x, `${where}.x`, refuse),
        y: expectFinite(value.y, `${where}.y`, refuse),
        w: expectFinite(value.w, `${where}.w`, refuse),
        h: expectFinite(value.h, `${where}.h`, refuse),
        source: decodeFileSource(value.source, `${where}.source`, refuse),
        ...(ranged ? { range: decodeFileRange(value.range, `${where}.range`, refuse) } : {}),
        ...(Object.hasOwn(value, "revision")
          ? { revision: expectName(value.revision, `${where}.revision`, refuse) }
          : {}),
      }
    }
  }
}

export const decodeBoard = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["revision", "shapes"], ["name", "selection", "selectedBy", "comments"], where, refuse)
  const revision = value.revision
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  ) {
    refuse(`${where}.revision must be a non-negative integer`)
  }
  if (!Array.isArray(value.shapes)) refuse(`${where}.shapes must be an array`)
  if (value.shapes.length > BOARD_MAX_SHAPES) {
    refuse(`${where}.shapes must hold at most ${BOARD_MAX_SHAPES} shapes`)
  }
  const shapes = value.shapes.map((shape: unknown, index: number) =>
    decodeBoardShape(shape, `${where}.shapes[${index}]`, refuse),
  )
  const ids = new Set<string>()
  for (const shape of shapes) {
    if (ids.has(shape.id)) refuse(`${where}.shapes repeats the id "${shape.id}"`)
    ids.add(shape.id)
  }
  const board: BoardRecord = { revision, shapes }
  if (Object.hasOwn(value, "name")) {
    board.name = expectText(value.name, `${where}.name`, BOARD_MAX_NAME_CHARS, refuse)
  }
  if (Object.hasOwn(value, "selection")) {
    if (!Array.isArray(value.selection)) {
      refuse(`${where}.selection must be an array`)
    }
    board.selection = value.selection.map((id: unknown, index: number) => {
      const selected = expectId(id, `${where}.selection[${index}]`, refuse)
      if (!ids.has(selected)) {
        refuse(`${where}.selection names a shape "${selected}" the board does not hold`)
      }
      return selected
    })
  }
  if (Object.hasOwn(value, "selectedBy")) {
    if (board.selection === undefined || board.selection.length === 0) {
      refuse(`${where}.selectedBy names a hand while nothing is selected`)
    }
    board.selectedBy = decodeSelector(value.selectedBy, `${where}.selectedBy`, refuse)
  }
  if (Object.hasOwn(value, "comments")) {
    board.comments = decodeBoardComments(value.comments, `${where}.comments`, refuse)
  }
  return board
}

export const decodeBoards = (
  value: unknown,
  where: string,
  refuse: Refuse,
  limit: number,
): BoardsRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const ids = Object.keys(value)
  if (ids.length === 0) refuse(`${where} must hold at least one board`)
  if (ids.length > limit) refuse(`${where} must hold at most ${limit} boards`)
  const boards: BoardsRecord = {}
  for (const id of ids) {
    expectId(id, `${where} board id`, refuse)
    boards[id] = decodeBoard(value[id], `${where}.${id}`, refuse)
  }
  return boards
}

export const decodeClosedBoards = (
  value: unknown,
  where: string,
  refuse: Refuse,
): ClosedBoardsRecord => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const ids = Object.keys(value)
  if (ids.length === 0) refuse(`${where} must hold at least one board`)
  const closed: ClosedBoardsRecord = {}
  for (const id of ids) {
    expectId(id, `${where} board id`, refuse)
    const entry = value[id]
    if (!isRecord(entry)) refuse(`${where}.${id} must be an object`)
    expectKeys(entry, ["closedAt"], ["name"], `${where}.${id}`, refuse)
    if (!isIsoStamp(entry.closedAt)) refuse(`${where}.${id}.closedAt must be a date`)
    closed[id] = {
      ...(Object.hasOwn(entry, "name") ? { name: expectText(entry.name, `${where}.${id}.name`, BOARD_MAX_NAME_CHARS, refuse) } : {}),
      closedAt: entry.closedAt,
    }
  }
  return closed
}

const clonePoint = (point: BoardPoint): BoardPoint => ({ x: point.x, y: point.y })

const cloneAnchor = (anchor: BoardAnchor): BoardAnchor =>
  typeof anchor === "string" ? anchor : { ...clonePoint(anchor), ...cloneAttachment(anchor) }

const cloneAttachment = (shape: BoardAttachment): BoardAttachment => {
  if (shape.anchor === undefined) return {}
  const anchor = { ...shape.anchor }
  return shape.placement === undefined ? { anchor } : { anchor, placement: { ...shape.placement } }
}

export const cloneBoardShape = (shape: BoardShape): BoardShape => {
  const link = {
    ...cloneAttachment(shape),
    ...(shape.link === undefined ? {} : { link: cloneBoardLink(shape.link) }),
    ...("place" in shape && shape.place !== undefined ? { place: { ...shape.place } } : {}),
  }
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
      return { ...shape, ...link }
    case "text":
      return { ...shape, ...link }
    case "arrow":
      return {
        ...shape,
        ...link,
        from: cloneAnchor(shape.from),
        to: cloneAnchor(shape.to),
        ...(shape.points === undefined ? {} : { points: shape.points.map(clonePoint) }),
      }
    case "line":
      return {
        ...shape,
        ...link,
        from: cloneAnchor(shape.from),
        to: cloneAnchor(shape.to),
      }
    case "path":
      return { ...shape, ...link, points: shape.points.map(clonePoint) }
    case "html":
      return { ...shape, ...link }
    case "file":
      return {
        ...shape,
        ...link,
        source: { ...shape.source },
        ...(shape.range === undefined ? {} : { range: { from: shape.range.from, to: shape.range.to } }),
      }
    case "mermaid":
      return { ...shape, ...link }
  }
}

export const cloneBoard = (board: BoardRecord): BoardRecord => ({
  ...(board.name === undefined ? {} : { name: board.name }),
  revision: board.revision,
  shapes: board.shapes.map(cloneBoardShape),
  ...(board.selection === undefined ? {} : { selection: [...board.selection] }),
  ...(board.selectedBy === undefined
    ? {}
    : {
        selectedBy:
          board.selectedBy === "user"
            ? "user"
            : "station" in board.selectedBy
              ? { station: board.selectedBy.station }
              : { session: board.selectedBy.session },
      }),
  ...(board.comments === undefined ? {} : { comments: board.comments.map(cloneBoardComment) }),
})

export const cloneBoards = (boards: BoardsRecord): BoardsRecord =>
  Object.fromEntries(
    Object.entries(boards).map(([id, board]) => [id, cloneBoard(board)]),
  )

export const boardElementSelector = (element: string): string => {
  if (/^[a-zA-Z_][\w-]*$/.test(element)) return `#${element}`
  const quoted = element.replace(/["\\\n\r\f]/g, char => `\\${char.codePointAt(0)!.toString(16)} `)
  return `[id="${quoted}"]`
}

export const transformBoardShape = (shape: BoardShape, origin: BoardPoint, scale: number): BoardShape => {
  const point = (at: BoardPoint) => ({ ...at, x: origin.x + at.x * scale, y: origin.y + at.y * scale })
  if (shape.kind === "path") return { ...shape, points: shape.points.map(point) }
  if (shape.kind === "arrow" || shape.kind === "line") {
    const from = typeof shape.from === "string" ? shape.from : point(shape.from)
    const to = typeof shape.to === "string" ? shape.to : point(shape.to)
    if (shape.kind === "arrow" && shape.points !== undefined) return { ...shape, from, to, points: shape.points.map(point) }
    return { ...shape, from, to }
  }
  if (shape.kind === "text") return { ...shape, ...point(shape), ...(shape.wrapWidth === undefined ? {} : { wrapWidth: shape.wrapWidth * scale }) }
  return { ...shape, ...point(shape), w: shape.w * scale, h: shape.h * scale }
}

export const shiftBoardShape = (shape: BoardShape, delta: BoardPoint): BoardShape => transformBoardShape(shape, delta, 1)

export const freeBoardShape = (shape: BoardShape, origin: BoardPoint, scale: number): BoardShape => {
  const free: Record<string, unknown> = { ...transformBoardShape(shape, origin, scale) }
  if (shape.kind === "arrow" || shape.kind === "line") {
    if (typeof shape.from !== "string" && shape.from.anchor !== undefined) free.from = shape.from
    if (typeof shape.to !== "string" && shape.to.anchor !== undefined) free.to = shape.to
  }
  delete free.anchor
  delete free.placement
  return decodeBoardShape(free, "freed shape", reason => { throw new Error(reason) })
}
