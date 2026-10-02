import { expectKeys, type Refuse } from "../../protocol/src/decode"
import { isIsoStamp } from "../../protocol/src/wire-vocabulary"
import { cloneBoardComment, decodeBoardComments, type BoardComment } from "./board-comments"

/**
 * Boards: the geometry a conversation's whiteboard holds, and the one
 * decoder every reader of it shares.
 *
 * A board is shapes at positions — rect, ellipse, text, arrow, freehand
 * path, file card, Mermaid diagram — and nothing else. Tend renders the geometry and
 * never reads what it means: a rectangle is a rectangle, whatever the text
 * inside it says. The one crossing into the rest of Tend is `link`: a shape
 * may name a session, and a renderer may paint that session's live facts
 * inside the geometry the author drew. Nothing here acts on a link; it is a
 * reference by id. A file card is the same kind of crossing: it names
 * where a file range came from and the bytes the daemon retains for it, by
 * reference — the board stores the provenance and reads none of it, and
 * the bytes never ride on a board. A Mermaid diagram is a content format
 * in the same way: the board keeps its source as bounded text, exactly as
 * given, and never parses it — only a screen's renderer draws it.
 *
 * This module is pure and shared three ways — the state document's boot
 * decoder, the daemon-to-daemon channel client, and the renderer's stream
 * decoder all read the same shape through `decodeBoards`. Like
 * wire-vocabulary it decides nothing about what happens on refusal: the
 * caller hands in its own `refuse`, so a corrupt document stops the boot
 * while a corrupt stream frame is merely dropped.
 */

export type BoardPoint = { x: number; y: number }

/** A shape's end of an arrow: a free point, or another shape's id. */
export type BoardAnchor = BoardPoint | string

/** The one binding: which session, if any, this shape stands for. */
export type BoardLink = { session: string }

/** A shape's colour, by NAME — never a hex. The renderer resolves each name
 *  per appearance (ink is the page's ink in light and in dark alike), so a
 *  board drawn under one theme reads under the other. Absent is ink. */
export const BOARD_COLORS = Object.freeze([
  "ink",
  "accent",
  "green",
  "amber",
  "brick",
  "muted",
] as const)
export type BoardColor = (typeof BOARD_COLORS)[number]

/** A text shape's size: 12 / 16 / 24 board px. Absent is "s" — exactly the
 *  one size every board had before sizes existed, so nothing moves. */
export const BOARD_TEXT_SIZES = Object.freeze(["s", "m", "l"] as const)
export type BoardTextSize = (typeof BOARD_TEXT_SIZES)[number]

/** A rect's corners: the rounded box boards have always drawn, or square,
 *  so boxes that share edges read as one grid. */
export const BOARD_CORNERS = Object.freeze(["round", "square"] as const)
export type BoardCorners = (typeof BOARD_CORNERS)[number]

/** A rect's fill: none, as boards have always drawn, or a wash of its own
 *  colour behind its words, its outline left in ink so washed boxes that
 *  share edges keep one grid. */
export const BOARD_FILLS = Object.freeze(["none", "wash"] as const)
export type BoardFill = (typeof BOARD_FILLS)[number]

/** Who routes an arrow: the daemon, or the hand that drew it. */
export const BOARD_ARROW_ROUTES = Object.freeze(["auto", "hand"] as const)
export type BoardArrowRoute = (typeof BOARD_ARROW_ROUTES)[number]

/** What an arrow or a line wears at an end (BD-58): nothing, the open
 *  arrow boards have always drawn, a hollow triangle, a hollow diamond or
 *  a filled one. Absent keeps today's drawing: an arrow's `to` end wears
 *  the open arrow, every other end nothing. */
export const BOARD_LINE_HEADS = Object.freeze(["none", "arrow", "triangle", "diamond", "filled-diamond"] as const)
export type BoardLineHead = (typeof BOARD_LINE_HEADS)[number]

/** The head an absent `toHead` means, per kind: an arrow points, a line does not. */
/** Each drawn head's size at the default stroke, in board px: how far it
 *  reaches back from its tip and how far each wing stands off the shaft.
 *  The open arrow is exactly the head boards drew before ends existed
 *  (BD-58); `board-line-ends.ts` draws from these. */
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

/** The ends and the stroke an arrow or a line may carry beyond its anchors. */
export type BoardLineEnds = {
  /** The head at `from`; absent is none. */
  fromHead?: BoardLineHead
  /** The head at `to`; absent is the kind's own default. */
  toHead?: BoardLineHead
  /** A dashed stroke; absent is solid. Only ever `true` on the wire — a
   *  `set` to `false` removes the field rather than storing it. */
  dash?: true
  /** Place this line's text beside its stroke when there is room; absent
   *  keeps the ordinary label placement. */
  labelBeside?: true
}

/** Where a file card points: a machine, a root on it, and a path under that
 *  root. Three names the board keeps and never interprets. */
export type BoardFileSource = {
  machine: string
  root: string
  path: string
}

/** The lines a card points at: 1-based, inclusive, `from` never after `to`. */
export type BoardFileRange = { from: number; to: number }

/** `group`: shapes sharing one id move, duplicate and delete together.
 *  Flat, unnamed and meaningless to Tend; absent is ungrouped. */
type ShapeBase = { id: string; link?: BoardLink; color?: BoardColor; group?: string }

export type BoardShape =
  | (ShapeBase & {
      /** A scriptless HTML document rendered inside this board rectangle. */
      kind: "html"
      x: number
      y: number
      w: number
      h: number
      html: string
    })
  | (ShapeBase & {
      kind: "rect"
      x: number
      y: number
      w: number
      h: number
      text?: string
      /** Square corners; absent is the rounded box boards have always drawn.
       *  A `set` back to "round" removes the field rather than storing it. */
      corners?: BoardCorners
      /** A wash of the colour; absent is no fill. A `set` back to "none"
       *  removes the field rather than storing it. */
      fill?: BoardFill
    })
  | (ShapeBase & {
      kind: "ellipse" | "diamond"
      x: number
      y: number
      w: number
      h: number
      text?: string
    })
  | (ShapeBase & {
      kind: "text"
      x: number
      y: number
      text: string
      /** Wrapping width in board pixels; absent keeps the default width. */
      wrapWidth?: number
      size?: BoardTextSize
      bold?: boolean
    })
  | (ShapeBase & {
      kind: "arrow"
      from: BoardAnchor
      to: BoardAnchor
      /** Intermediate board points: absent is the original straight arrow. */
      points?: BoardPoint[]
      /** Whose route the points are. "auto" hands them to the daemon, which
       *  recomputes them around the other shapes on every patch that moves
       *  anything; "hand" (and absent, which every board drawn before routing
       *  existed means) says the points are the author's own. */
      route?: BoardArrowRoute
      text?: string
    } & BoardLineEnds)
  | (ShapeBase & {
      /** A line is an arrow without a head — until its ends are given one. */
      kind: "line"
      from: BoardAnchor
      to: BoardAnchor
      text?: string
    } & BoardLineEnds)
  | (ShapeBase & {
      kind: "path"
      points: BoardPoint[]
      /** The stroke's weight — a pen's pressure, one number per path.
       *  Absent is BOARD_PATH_WIDTH_DEFAULT; a mouse never writes one. */
      width?: number
    })
  | (ShapeBase & {
      /** A file named as a card (DK-04). ONE element, not two: a card points
       *  at a file, and with a `range` it points at some lines of it. An
       *  agent that means "this file" and one that means "these lines" reach
       *  for the same shape and add a field, rather than choosing between
       *  two spellings of one idea.
       *
       *  A card carries no bytes — that is what keeps a board snapshot a
       *  drawing — and it never stands for a session, so `link` is refused. */
      kind: "file"
      x: number
      y: number
      w: number
      h: number
      source: BoardFileSource
      /** The lines it points at; absent means the whole file. */
      range?: BoardFileRange
      /** The sha256 of the file's bytes when those lines were read. A FACT
       *  TO COMPARE, never an address to fetch: it says whether the lines
       *  still read as they did, and there is nowhere to look it up. Only
       *  meaningful beside a range, so it is refused without one. */
      revision?: string
    })
  | (ShapeBase & {
      /** A Mermaid diagram (BD-53): its source, kept byte for byte, drawn
       *  by Mermaid on the person's screen inside this box. The board never
       *  reads the source; the agent's image shows a labelled placeholder.
       *  No colour — Mermaid draws its own. */
      kind: "mermaid"
      color?: never
      x: number
      y: number
      w: number
      h: number
      source: string
    })

export type BoardShapeKind = BoardShape["kind"]

/** How long any one name on a file card may be — a machine, a root, a
 *  path, a revision, a reference. A name, never the bytes. */
export const BOARD_MAX_CARD_CHARS = 512

/** How long a diagram's source may be: Mermaid's own `maxTextSize`. */
export const BOARD_MAX_MERMAID_CHARS = 50_000

/** A freehand path's stroke when it names none, and the widest a pen
 *  can press — the renderer's unit, the same on every screen. */
export const BOARD_PATH_WIDTH_DEFAULT = 1.25
export const BOARD_PATH_WIDTH_MAX = 8

/** Round a sampled route while retaining its exact endpoints. Two
 *  corner-cutting passes are enough to read as a curve at board scale;
 *  the shared path bound keeps the result safe to persist. */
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

/** How wide a routed arrow's corner arc is. A right angle at board scale
 *  reads as a bend, not a kink, once the corner is rounded this far. */
export const BOARD_ROUTE_CORNER_PX = 12

/** How many points sample each rounded corner. Four is enough to read as an
 *  arc and cheap enough that a long route stays well inside the path bound. */
const ROUTE_CORNER_SAMPLES = 4

const pathWithin = (points: BoardPoint[]): BoardPoint[] => {
  if (points.length <= BOARD_MAX_PATH_POINTS) return points
  const step = (points.length - 1) / (BOARD_MAX_PATH_POINTS - 1)
  return Array.from({ length: BOARD_MAX_PATH_POINTS }, (_, index) => points[Math.round(index * step)]!)
}

/** Round a polyline's interior corners without ever leaving the corridor the
 *  polyline runs in: each corner becomes a short arc whose radius is clamped
 *  to half of the shorter adjacent segment, so the curve stays inside the two
 *  legs it joins. (Chaikin smoothing cuts a quarter off every segment and
 *  would swing a route back into the box it was found around — which is why
 *  `smoothBoardPoints` is for hand-drawn curves and this is for routes.)
 *  The endpoints come back exact. */
export const roundCorners = (
  points: readonly BoardPoint[],
  radius = BOARD_ROUTE_CORNER_PX,
  /** How much of the first and the last leg stays straight: a head worn
   *  there (BD-58) stands on a straight leg, never across a bend. */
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

/** THE polyline an arrow or a line is drawn, hit-tested and measured along —
 *  the canvas, the image and the pen all ask this one function, so what the
 *  eye sees is what the finger grabs.
 *
 *  A line, or an arrow with no points, runs straight. An arrow the daemon
 *  routed (`route: "auto"`) runs orthogonally with rounded corners. An
 *  arrow whose points are the author's own runs as the smooth curve boards
 *  have always drawn. */
export const renderedArrowRoute = (
  shape: Extract<BoardShape, { kind: "arrow" | "line" }>,
  from: BoardPoint,
  to: BoardPoint,
): BoardPoint[] => {
  const points = shape.kind === "arrow" ? shape.points : undefined
  if (points === undefined || points.length === 0) return [from, to]
  const whole = [from, ...points, to]
  if (!(shape.kind === "arrow" && shape.route === "auto")) return smoothBoardPoints(whole)
  /* A head that is not today's drawing keeps its length of the leg it
     stands on straight; today's arrows round exactly as before. */
  const reach = (head: BoardLineHead | undefined, today: BoardLineHead): number =>
    head === undefined || head === today || head === "none" ? 0 : BOARD_HEAD_SIZE[head].length
  return roundCorners(whole, BOARD_ROUTE_CORNER_PX, { start: reach(shape.fromHead, "none"), end: reach(shape.toHead, "arrow") })
}

/** A polyline's length. */
export const routeLength = (route: readonly BoardPoint[]): number => {
  let total = 0
  for (let index = 1; index < route.length; index += 1) {
    total += Math.hypot(route[index]!.x - route[index - 1]!.x, route[index]!.y - route[index - 1]!.y)
  }
  return total
}

/** The point half-way ALONG a polyline — where an arrow's label sits. By
 *  length, not by index: a straight arrow is two points and its label
 *  belongs between them, not on its head; a routed one puts the label on
 *  its middle leg. */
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

/* ————— segments against segments and boxes ————— */

const SEGMENT_EPS = 1e-6

/** Does the open segment pass through the rect's interior? Liang–Barsky, so
 *  a segment that merely grazes an edge is not a crossing. */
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

/** Do two segments cross properly: each one's ends strictly either side of
 *  the other? Touching or collinear is not a crossing. */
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

/* ————— where an arrow's ends are painted ————— */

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
      /* A line at a line: its midpoint, one hop only. */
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

/** Where the segment from a place's centre toward `toward` leaves it: the
 *  rect's side, the ellipse's rim, the diamond's facet. */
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

/** A line's two ends where the canvas paints them, or nothing when an end
 *  names a shape the board no longer holds. */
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

/** The painted route: clipped ends, then the arrow's own waypoints. */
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

/** The kinds that are a box: the same four numbers, drawn differently. */
export const isBoxKind = (kind: string): kind is "rect" | "ellipse" | "diamond" =>
  kind === "rect" || kind === "ellipse" || kind === "diamond"
/** The kinds with a frame the hand and a session link treat as a box:
 *  the three boxes and a Mermaid diagram (BD-53), whose box is its room. */
export const isFramedKind = (kind: string): kind is "rect" | "ellipse" | "diamond" | "mermaid" =>
  isBoxKind(kind) || kind === "mermaid"
/** The shapes whose geometry is their frame, including HTML pages. */
export const isBoundedShape = (shape: BoardShape): shape is Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" | "file" | "html" | "mermaid" }> =>
  isFramedKind(shape.kind) || shape.kind === "file" || shape.kind === "html"
/** The kinds that run between two anchors. */
export const isLineKind = (kind: string): kind is "arrow" | "line" =>
  kind === "arrow" || kind === "line"

export type BoardRecord = {
  /** Plain text the author gave the board; absent is unnamed. */
  name?: string
  /** Bumped once per accepted patch, never per op. */
  revision: number
  shapes: BoardShape[]
  /** The shared focus: what either hand has picked out. Absent is none. */
  selection?: string[]
  /** Whose hand picked it: the user's, or the session's whose credential
   *  sent the select. Present exactly when `selection` is. */
  selectedBy?: BoardSelector
  /** What the person said about the drawing (board-comments.ts), oldest
   *  first. Absent is none. Never counted in `revision`. */
  comments?: BoardComment[]
}

/** The hand behind a selection. Station code selects as the user. */
/** Whose hand: the user's, a conversation's, or a station's — the same
 *  three owners a board can have. */
export type BoardSelector = "user" | { session: string } | { station: string }

export type BoardsRecord = Record<string, BoardRecord>

/** A board the person closed, and when. A conversation keeps the newest
 *  BOARDS_MAX_CLOSED_PER_SESSION by `closedAt`, never by id. */
export type ClosedBoardRecord = { board: BoardRecord; closedAt: string }

export type ClosedBoardsRecord = Record<string, ClosedBoardRecord>

/* The bounds. A board is a drawing someone reads, not a log: over any of
   these the patch refuses speakably rather than dropping a stroke. */
export const BOARDS_MAX_PER_SESSION = 8
/** A station's boards are keyed by what the station draws about (a workspace
 *  may keep a notes board), so the shelf is wider than a conversation's. */
export const BOARDS_MAX_PER_STATION = 64
/** A conversation keeps its most recently closed boards for restore; closing
 *  one more forgets the oldest. */
export const BOARDS_MAX_CLOSED_PER_SESSION = 8
export const BOARD_MAX_SHAPES = 500
export const BOARD_MAX_PATH_POINTS = 2_000
export const BOARD_MAX_HTML_CHARS = 131_072
export const BOARD_MAX_TEXT_CHARS = 2_000
export const BOARD_MAX_NAME_CHARS = 80
export const BOARD_MAX_ID_CHARS = 64
export const BOARD_MAX_BYTES = 256 * 1024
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

const decodeAnchor = (
  value: unknown,
  where: string,
  refuse: Refuse,
): BoardAnchor =>
  typeof value === "string"
    ? expectId(value, where, refuse)
    : decodeBoardPoint(value, where, refuse)

const decodeLink = (value: unknown, where: string, refuse: Refuse): BoardLink => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, ["session"], [], where, refuse)
  return { session: expectId(value.session, `${where}.session`, refuse) }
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
/** The optional keys every ShapeBase carries. */
const BASE_OPTIONAL_KEYS = ["link", "color", "group"] as const

/** A `set`'s fields merged onto the standing shape, ready for the decoder —
 *  with an end set back to its default REMOVED rather than stored (BD-58):
 *  `fromHead: "none"`, `toHead` at the kind's own default, `dash: false`.
 *  Absent is the one spelling of today's drawing, so a shape whose ends were
 *  changed and changed back reads exactly as it did before. `group: null`
 *  ungroups the same way, and `corners: "round"` and `fill: "none"` (or a
 *  kind that is no longer a rect) drop square corners and the wash. Every
 *  other field merges as it always has. */
export const mergeShapeFields = (standing: BoardShape, fields: Readonly<Record<string, unknown>>): Record<string, unknown> => {
  const merged: Record<string, unknown> = { ...standing, ...fields }
  if (merged.group === null) delete merged.group
  if (merged.corners === "round" || merged.kind !== "rect") delete merged.corners
  if (merged.fill === "none" || merged.kind !== "rect") delete merged.fill
  if (isLineKind(standing.kind)) {
    if (merged.fromHead === "none") delete merged.fromHead
    if (merged.toHead === BOARD_LINE_HEAD_DEFAULT[standing.kind]) delete merged.toHead
    if (merged.dash === false) delete merged.dash
  }
  return merged
}

/** One shape, whole and exact for its kind. The geometry is checked for
 *  being numbers, never for making sense: a zero-width rect is a drawing. */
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
  const base = (): ShapeBase => ({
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
  })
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
  /* The ends (BD-58): each head one of the five names, the dash only ever
     `true` — `false` is refused, because absent is the one spelling of a
     solid stroke and a `set` to false removes the field instead. */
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
        ["text", "corners", "fill", ...BASE_OPTIONAL_KEYS],
        where,
        refuse,
      )
      return {
        ...base(),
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
        ["text", ...BASE_OPTIONAL_KEYS],
        where,
        refuse,
      )
      return {
        ...base(),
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
      expectKeys(value, ["id", "kind", "x", "y", "w", "h", "html"], BASE_OPTIONAL_KEYS, where, refuse)
      const w = expectFinite(value.w, `${where}.w`, refuse)
      const h = expectFinite(value.h, `${where}.h`, refuse)
      if (w <= 0 || h <= 0) refuse(`${where} HTML dimensions must be positive`)
      return { ...base(), kind: "html", x: expectFinite(value.x, `${where}.x`, refuse),
        y: expectFinite(value.y, `${where}.y`, refuse), w, h,
        html: expectText(value.html, `${where}.html`, BOARD_MAX_HTML_CHARS, refuse) }
    }
    case "mermaid": {
      /* The source is opaque, bounded text: kept exactly, never trimmed or
         normalised, never parsed. A diagram is drawn inside its box, so the
         box must have room — unlike a rect, a zero size is refused. */
      expectKeys(value, ["id", "kind", "x", "y", "w", "h", "source"], ["link", "group"], where, refuse)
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
        kind: "mermaid",
        x: expectFinite(value.x, `${where}.x`, refuse),
        y: expectFinite(value.y, `${where}.y`, refuse),
        w: size("w"),
        h: size("h"),
        source,
      }
    }
    case "file": {
      /* No `text` and no `link`: a card carries no bytes and is nobody's
         session box. `revision` is refused without a `range` — it says
         whether the LINES still read as they did, so it means nothing
         beside a card that names a whole file. */
      expectKeys(
        value,
        ["id", "kind", "x", "y", "w", "h", "source"],
        ["range", "revision", "color", "group"],
        where,
        refuse,
      )
      const ranged = Object.hasOwn(value, "range")
      if (!ranged && Object.hasOwn(value, "revision")) {
        refuse(`${where}.revision needs a range: it says whether those lines still read as they did`)
      }
      return {
        ...base(),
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

/** One owner's boards by id, at most `limit` of them — never fewer than its
 *  writer lets it hold, so a read never refuses what a write accepted. Absent
 *  upstream means none; here an empty object is refused so "no boards" has
 *  exactly one spelling. */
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
    expectKeys(entry, ["board", "closedAt"], [], `${where}.${id}`, refuse)
    if (!isIsoStamp(entry.closedAt)) refuse(`${where}.${id}.closedAt must be a date`)
    closed[id] = { board: decodeBoard(entry.board, `${where}.${id}.board`, refuse), closedAt: entry.closedAt }
  }
  return closed
}

const clonePoint = (point: BoardPoint): BoardPoint => ({ x: point.x, y: point.y })

const cloneAnchor = (anchor: BoardAnchor): BoardAnchor =>
  typeof anchor === "string" ? anchor : clonePoint(anchor)

export const cloneBoardShape = (shape: BoardShape): BoardShape => {
  const link = shape.link === undefined ? {} : { link: { session: shape.link.session } }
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

/* The document's values are the writer's own; every reader hands back a
   copy so nothing a caller holds is the document. */
export const cloneBoards = (boards: BoardsRecord): BoardsRecord =>
  Object.fromEntries(
    Object.entries(boards).map(([id, board]) => [id, cloneBoard(board)]),
  )
