/**
 * The pen: the whiteboard's gestures as pure logic.
 *
 * A gesture is pointer down → moves → up. This module holds what the
 * canvas would otherwise tangle into event handlers: which tool the press
 * starts, what the preview looks like mid-drag, and — at the up — the ONE
 * `board.patch` the gesture is worth. Never a stream: a drawn rect is one
 * `add`, a moved selection is one patch of `set`s, a stroke is one `add`
 * with its points simplified, an erase is one patch of `remove`s. The
 * canvas maps pointer events to board coordinates, feeds them here, and
 * applies what comes back.
 *
 * A still press on a shape picks it in every drawing tool, with a mouse or
 * a finger, and the tool stays what it was; the pen in an ink tool
 * (pencil, smart, eraser) always inks, so its still press is a dot (BD-04).
 *
 * The tools and their keys are Excalidraw's, where they fit: select (V/1),
 * hand (H), rect (R/2), diamond (D/3), ellipse (O/4), arrow (A/5), line
 * (L/6), pencil (P/7), text (T/8), smart pencil (S/9), eraser (E), and
 * comment (N) — the one tool that draws nothing: the canvas picks the shape
 * under its press itself, and on the bare sheet it pans. Shift constrains a
 * new box to a square and a line to 45°, and holds a resized box or group
 * to its own ratio.
 *
 * Everything is in board units (the camera is the canvas's business), so a
 * test drives a gesture with plain numbers and reads the op it produces.
 */

import {
  BOARD_MAX_PATH_POINTS,
  isBoxKind,
  isLineKind,
  renderedArrowRoute,
  routeMidpoint,
  smoothBoardPoints,
  type BoardAnchor,
  type BoardPoint,
  type BoardShape,
} from "../../../boards/src/board-geometry"
import { boardArrowLabel, boardShapeBounds, type BoardBounds } from "../../../boards/src/board-layout"
import type { BoardOp } from "../../../tend/src/index"
import { screenToBoard } from "./screen-pixels"
import { snapBounds, snapPoint, type SnapGuide, type SnapTarget } from "./snap"
export { screenToBoard } from "./screen-pixels"

export type Tool =
  | "select"
  | "hand"
  | "rect"
  | "diamond"
  | "ellipse"
  | "arrow"
  | "line"
  | "path"
  | "smart"
  | "text"
  | "eraser"
  | "comment"

export const TOOLS: readonly Tool[] = [
  "select",
  "hand",
  "smart",
  "rect",
  "diamond",
  "ellipse",
  "arrow",
  "line",
  "path",
  "text",
  "eraser",
  "comment",
]

/** Each tool's keys: a letter and, for the drawing tools, Excalidraw's
 *  digit. The sheet's keys (sheet-keys.ts) read every one; the strip
 *  prints the letter. */
export const TOOL_KEYS: Record<Tool, readonly string[]> = {
  select: ["v", "1"],
  hand: ["h"],
  rect: ["r", "2"],
  diamond: ["d", "3"],
  ellipse: ["o", "4"],
  arrow: ["a", "5"],
  line: ["l", "6"],
  path: ["p", "7"],
  smart: ["s", "9"],
  text: ["t", "8"],
  eraser: ["e"],
  comment: ["n"],
}

/** A click without a drag: the box a rect, diamond or ellipse gets. */
export const DEFAULT_BOX = { w: 160, h: 60 } as const
/** A press that travels less than this, in board units, is a click. */
export const CLICK_SLOP = 3
/** A stroke keeps a point only when it is at least this far from the last
 *  kept one — the wobble a pointer reports is not the line the hand drew. */
export const PATH_MIN_STEP = 2
/** What pressed, as the PointerEvent names it. */
export type Pointer = "mouse" | "touch" | "pen"
/** A PointerEvent's `pointerType` as one of the three; a mouse when unsaid
 *  or unknown. */
export const pointerOf = (type: string | undefined): Pointer => (type === "pen" ? "pen" : type === "touch" ? "touch" : "mouse")
/** The room a pointer has to be near a line to be on it, in SCREEN pixels
 *  (BD-10): a mouse is precise, a fingertip and a pencil tip are not. Text
 *  is reached half as far. */
export const REACH_PX: Readonly<Record<Pointer, number>> = { mouse: 6, touch: 12, pen: 12 }
/** A handle's click slop, in board units, at the camera's scale: CLICK_SLOP
 *  read as screen pixels, so a small drag at a high zoom is still a drag. */
export const slopAt = (scale: number): number => screenToBoard(CLICK_SLOP, scale)
/** How far an arrow's end travels on SCREEN before it lets go of what it
 *  is bound to (BD-08): CLICK_SLOP for a mouse; a fingertip and a pencil
 *  tip wobble further on a press that meant only to pick. */
export const END_SLOP_PX: Readonly<Record<Pointer, number>> = { mouse: CLICK_SLOP, touch: 10, pen: 10 }
/** A pointer's reach, in board units, at the camera's scale. */
export const reachFor = (pointer: Pointer, scale: number): number => screenToBoard(REACH_PX[pointer], scale)
/** What a duplicate is offset by. */
export const DUPLICATE_OFFSET = { x: 10, y: 10 } as const
export type Corner = "nw" | "ne" | "sw" | "se"

export type Box = { x: number; y: number; w: number; h: number }
type BoxShape = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>
/** A shape with a frame the hand resizes by its corners: the three boxes
 *  and a Mermaid diagram (BD-53), whose box is the drawing's room. */
type FramedShape = BoxShape | Extract<BoardShape, { kind: "html" | "mermaid" }>
type LineShape = Extract<BoardShape, { kind: "arrow" | "line" }>
export type Ends = { from: BoardPoint; to: BoardPoint }

/** The shape-level readings of the kind guards. */
export const isBox = (shape: BoardShape): shape is BoxShape => isBoxKind(shape.kind)
export const isResizable = (shape: BoardShape): shape is FramedShape => isBox(shape) || shape.kind === "html" || shape.kind === "mermaid"
export const isFramed = isResizable
export const isLine = (shape: BoardShape): shape is LineShape => isLineKind(shape.kind)

/** A fresh shape id, client-side, in the same voice as a board's. */
export const newShapeId = (): string =>
  `s-${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`

/** A fresh group id, in the same voice. */
export const newGroupId = (): string =>
  `g-${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`

/* ————— groups (BD-22) ————— */

/** The ids widened to every member of each group they touch, in board order. */
export const withGroups = (shapes: readonly BoardShape[], ids: Iterable<string>): string[] => {
  const picked = new Set(ids)
  const groups = new Set(shapes.flatMap((shape) => (picked.has(shape.id) && shape.group !== undefined ? [shape.group] : [])))
  return shapes
    .filter((shape) => picked.has(shape.id) || (shape.group !== undefined && groups.has(shape.group)))
    .map((shape) => shape.id)
}

/** Whether these shapes already share one group. */
export const isOneGroup = (shapes: readonly BoardShape[]): boolean =>
  shapes.length > 0 && shapes[0]!.group !== undefined && shapes.every((shape) => shape.group === shapes[0]!.group)

/** ⌘G: the selection under one fresh group id, one `set` per shape. Nothing
 *  for fewer than two shapes, or for shapes that already share a group. */
export const groupOps = (shapes: readonly BoardShape[], ids: ReadonlySet<string>, id: () => string): BoardOp[] => {
  const members = shapes.filter((shape) => ids.has(shape.id))
  if (members.length < 2 || isOneGroup(members)) return []
  const group = id()
  return members.map((shape) => ({ op: "set", id: shape.id, fields: { group } }))
}

/** ⌘⇧G: every group the selection touches, ungrouped — one `set` per member. */
export const ungroupOps = (shapes: readonly BoardShape[], ids: ReadonlySet<string>): BoardOp[] => {
  const members = new Set(withGroups(shapes, ids))
  return shapes
    .filter((shape) => members.has(shape.id) && shape.group !== undefined)
    .map((shape) => ({ op: "set", id: shape.id, fields: { group: null } }))
}

/* ————— geometry ————— */

export const normalizeBox = (from: BoardPoint, to: BoardPoint): Box => ({
  x: Math.min(from.x, to.x),
  y: Math.min(from.y, to.y),
  w: Math.abs(to.x - from.x),
  h: Math.abs(to.y - from.y),
})

/** Shift on a box: a square, grown to the longer side, in the drag's
 *  direction. */
export const squareBox = (from: BoardPoint, to: BoardPoint): Box => {
  const side = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y))
  const x = to.x >= from.x ? from.x : from.x - side
  const y = to.y >= from.y ? from.y : from.y - side
  return { x, y, w: side, h: side }
}

/** Shift on a line: the end snapped to the nearest 45° from the start. */
export const snapAngle = (from: BoardPoint, to: BoardPoint): BoardPoint => {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  if (length === 0) return to
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length }
}

const distance = (a: BoardPoint, b: BoardPoint): number => Math.hypot(a.x - b.x, a.y - b.y)

const distanceToSegment = (p: BoardPoint, a: BoardPoint, b: BoardPoint): number => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  if (length === 0) return distance(p, a)
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length))
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy })
}

/** Whether a point is inside a box shape, by the shape's own outline. */
export const insideBox = (shape: BoxShape, point: BoardPoint): boolean => {
  const rx = shape.w / 2
  const ry = shape.h / 2
  if (shape.kind === "rect") {
    return point.x >= shape.x && point.x <= shape.x + shape.w && point.y >= shape.y && point.y <= shape.y + shape.h
  }
  if (rx <= 0 || ry <= 0) return false
  const nx = (point.x - (shape.x + rx)) / rx
  const ny = (point.y - (shape.y + ry)) / ry
  return shape.kind === "ellipse" ? nx * nx + ny * ny <= 1 : Math.abs(nx) + Math.abs(ny) <= 1
}

const insideBounds = (bounds: BoardBounds, point: BoardPoint, margin: number): boolean =>
  point.x >= bounds.x0 - margin && point.x <= bounds.x1 + margin &&
  point.y >= bounds.y0 - margin && point.y <= bounds.y1 + margin

const connectorLabelBounds = (shape: LineShape, route: readonly BoardPoint[], shapes: readonly BoardShape[]): BoardBounds | undefined => {
  if (!shape.text?.trim()) return undefined
  const label = boardArrowLabel(shape, routeMidpoint(route), shapes)
  return { x0: label.x - label.width / 2, y0: label.y - label.height / 2, x1: label.x + label.width / 2, y1: label.y + label.height / 2 }
}

/** The shape under a point, topmost first — the same order the drawing
 *  paints them in reverse. `ends` resolves arrows and lines the way the
 *  canvas draws them, so a hit on one is a hit on the line actually shown.
 *  `reach` is in board units: `reachFor` the pointer at the camera's scale;
 *  unsaid, a mouse's at 100 %. Text is reached half as far. */
export const hitShape = (
  shapes: readonly BoardShape[],
  point: BoardPoint,
  ends: (line: LineShape) => Ends | undefined,
  reach = REACH_PX.mouse,
): BoardShape | undefined => {
  const textReach = reach / 2
  for (let index = shapes.length - 1; index >= 0; index -= 1) {
    const shape = shapes[index]!
    switch (shape.kind) {
      case "rect":
      case "ellipse":
      case "diamond":
        if (insideBox(shape, point)) return shape
        break
      case "html":
      case "file":
      case "mermaid":
        /* A card is a rect to the finger (DK-04); so is a diagram's box. */
        if (point.x >= shape.x && point.x <= shape.x + shape.w && point.y >= shape.y && point.y <= shape.y + shape.h) return shape
        break
      case "text": {
        const bounds = boardShapeBounds(shape)
        if (bounds !== undefined && insideBounds(bounds, point, textReach)) return shape
        break
      }
      case "arrow":
      case "line": {
        const line = ends(shape)
        if (line === undefined) break
        const route = renderedArrowRoute(shape, line.from, line.to)
        const label = connectorLabelBounds(shape, route, shapes)
        if (label !== undefined && insideBounds(label, point, textReach)) return shape
        for (let at = 1; at < route.length; at += 1) {
          if (distanceToSegment(point, route[at - 1]!, route[at]!) <= reach) return shape
        }
        break
      }
      case "path":
        for (let at = 1; at < shape.points.length; at += 1) {
          if (distanceToSegment(point, shape.points[at - 1]!, shape.points[at]!) <= reach) return shape
        }
        if (shape.points.length === 1 && distance(point, shape.points[0]!) <= reach) return shape
        break
    }
  }
  return undefined
}

/** A stroke's points, kept sparse: a point closer than PATH_MIN_STEP to
 *  the last kept one is the pointer's wobble; over the store's cap, the
 *  stroke is thinned evenly rather than cut off. */
export const simplifyPath = (points: readonly BoardPoint[]): BoardPoint[] => {
  const kept: BoardPoint[] = []
  for (const point of points) {
    const last = kept[kept.length - 1]
    if (last === undefined || distance(last, point) >= PATH_MIN_STEP) kept.push(point)
  }
  if (kept.length <= BOARD_MAX_PATH_POINTS) return kept
  const step = (kept.length - 1) / (BOARD_MAX_PATH_POINTS - 1)
  return Array.from({ length: BOARD_MAX_PATH_POINTS }, (_, index) => kept[Math.round(index * step)]!)
}

/** A one-stroke arrow: a straight or curved shaft reaches the tip, then
 *  the hand draws two short wings on opposite sides and returns through
 *  the tip. A curved shaft keeps its intermediate route points. */
const arrowStroke = (points: readonly BoardPoint[], id: string): LineShape | undefined => {
  if (points.length < 5) return undefined
  const from = points[0]!
  for (let tipIndex = 1; tipIndex <= points.length - 4; tipIndex += 1) {
    const to = points[tipIndex]!
    const shaftPoints = points.slice(0, tipIndex + 1)
    const traveled = shaftPoints.slice(1).reduce(
      (total, point, index) => total + distance(shaftPoints[index]!, point),
      0,
    )
    const direct = distance(from, to)
    if (traveled < 30 || direct < 20) continue
    const reach = Math.max(4, Math.min(12, traveled * 0.06))
    const tangentSpan = Math.max(12, Math.min(40, traveled * 0.2))
    let tangentIndex = tipIndex - 1
    while (tangentIndex > 0 && distance(shaftPoints[tangentIndex]!, to) < tangentSpan) tangentIndex -= 1
    const tangentFrom = shaftPoints[tangentIndex]!
    const tangent = distance(tangentFrom, to)
    if (tangent === 0) continue
    const ux = (to.x - tangentFrom.x) / tangent
    const uy = (to.y - tangentFrom.y) / tangent
    const minWing = Math.max(8, Math.min(20, traveled * 0.08))
    const maxWing = traveled * 0.45
    let firstSide = 0
    let returned = false
    let oppositeWing = false
    for (const point of points.slice(tipIndex + 1)) {
      const dx = point.x - to.x
      const dy = point.y - to.y
      const length = Math.hypot(dx, dy)
      if (length <= reach && firstSide !== 0) {
        returned = true
        continue
      }
      const behind = -(dx * ux + dy * uy)
      const across = ux * dy - uy * dx
      if (length < minWing || length > maxWing || behind <= reach || Math.abs(across) <= reach) continue
      const side = Math.sign(across)
      if (firstSide === 0) firstSide = side
      else if (returned && side !== firstSide) oppositeWing = true
    }
    if (oppositeWing) {
      const straightReach = Math.max(4, direct * 0.06)
      const straight = traveled <= direct * 1.15
        && shaftPoints.every((point) => distanceToSegment(point, from, to) <= straightReach)
      return {
        id,
        kind: "arrow",
        from,
        to,
        ...(straight ? {} : { points: shaftPoints.slice(1, -1) }),
      }
    }
  }
  return undefined
}

const bendCount = (points: readonly BoardPoint[]): number => {
  let bends = 0
  for (let index = 1; index < points.length - 1; index += 1) {
    const before = points[index - 1]!
    const at = points[index]!
    const after = points[index + 1]!
    const into = { x: at.x - before.x, y: at.y - before.y }
    const out = { x: after.x - at.x, y: after.y - at.y }
    const scale = Math.hypot(into.x, into.y) * Math.hypot(out.x, out.y)
    if (scale === 0) continue
    const cosine = Math.max(-1, Math.min(1, (into.x * out.x + into.y * out.y) / scale))
    if (Math.acos(cosine) >= Math.PI / 6) bends += 1
  }
  return bends
}

/** Round an intentional open multi-bend stroke, retaining the first and
 *  last point and thinning only if the board's path bound requires it. */
const smoothCurve = (points: readonly BoardPoint[]): BoardPoint[] | undefined => {
  if (points.length < 6 || bendCount(points) < 3) return undefined
  const traveled = points.slice(1).reduce((total, point, index) => total + distance(points[index]!, point), 0)
  const from = points[0]!
  const to = points[points.length - 1]!
  if (traveled < 40 || distance(from, to) <= Math.max(12, traveled * 0.1)) return undefined
  return smoothBoardPoints(points)
}

/** A confidently straight stroke, or nothing. Both a small maximum wobble
 *  and little backtracking are required, so a loose sketch remains ink. */
const straightStroke = (points: readonly BoardPoint[], id: string): LineShape | undefined => {
  const from = points[0]
  const to = points[points.length - 1]
  if (from === undefined || to === undefined) return undefined
  const direct = distance(from, to)
  if (direct < 20) return undefined
  const traveled = points.slice(1).reduce((total, point, index) => total + distance(points[index]!, point), 0)
  const reach = Math.max(4, direct * 0.06)
  if (traveled > direct * 1.12 || points.some((point) => distanceToSegment(point, from, to) > reach)) return undefined
  return { id, kind: "line", from, to }
}

const closedStrokeBox = (points: readonly BoardPoint[]): Box | undefined => {
  const from = points[0]
  const to = points[points.length - 1]
  if (from === undefined || to === undefined || points.length < 6) return undefined
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const point of points) {
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
  }
  const box = { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
  const diagonal = Math.hypot(box.w, box.h)
  if (box.w < 20 || box.h < 20 || distance(from, to) > Math.max(12, diagonal * 0.2)) return undefined
  return box
}

const ellipseError = (points: readonly BoardPoint[], box: Box): number => {
  const rx = box.w / 2
  const ry = box.h / 2
  const cx = box.x + rx
  const cy = box.y + ry
  return (
    points.reduce(
      (sum, point) => sum + Math.abs(Math.hypot((point.x - cx) / rx, (point.y - cy) / ry) - 1),
      0,
    ) / points.length
  )
}

const rectangleError = (points: readonly BoardPoint[], box: Box): number =>
  points.reduce((sum, point) => {
    const x = (point.x - box.x) / box.w
    const y = (point.y - box.y) / box.h
    return sum + Math.min(x, 1 - x, y, 1 - y)
  }, 0) / points.length

const diamondError = (points: readonly BoardPoint[], box: Box): number => {
  const rx = box.w / 2
  const ry = box.h / 2
  const cx = box.x + rx
  const cy = box.y + ry
  return (
    points.reduce(
      (sum, point) =>
        sum + Math.abs(Math.abs((point.x - cx) / rx) + Math.abs((point.y - cy) / ry) - 1),
      0,
    ) / points.length
  )
}

const closedShape = (
  points: readonly BoardPoint[],
  box: Box,
  id: string,
): Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }> | undefined => {
  const candidates = [
    { kind: "rect" as const, error: rectangleError(points, box), limit: 0.12 },
    { kind: "ellipse" as const, error: ellipseError(points, box), limit: 0.18 },
    { kind: "diamond" as const, error: diamondError(points, box), limit: 0.18 },
  ].filter((candidate) => candidate.error <= candidate.limit)
  const best = candidates.sort((a, b) => a.error - b.error)[0]
  return best === undefined ? undefined : { id, kind: best.kind, ...box }
}

/** What the smart pencil can say with confidence. An uncertain stroke is
 *  still the freehand line the person drew. */
export const recognizeSmartStroke = (points: readonly BoardPoint[], id: string): BoardShape => {
  const arrow = arrowStroke(points, id)
  if (arrow !== undefined) return arrow
  const line = straightStroke(points, id)
  if (line !== undefined) return line
  const box = closedStrokeBox(points)
  const shape = box === undefined ? undefined : closedShape(points, box, id)
  if (shape !== undefined) return shape
  const curve = smoothCurve(points)
  return { id, kind: "path", points: curve ?? [...points] }
}

/** The corners of a box, for a single selected box shape's handles. */
export const cornersOf = (box: Box): Record<Corner, BoardPoint> => ({
  nw: { x: box.x, y: box.y },
  ne: { x: box.x + box.w, y: box.y },
  sw: { x: box.x, y: box.y + box.h },
  se: { x: box.x + box.w, y: box.y + box.h },
})

const OPPOSITE: Readonly<Record<Corner, Corner>> = { nw: "se", ne: "sw", sw: "ne", se: "nw" }

/** The way a corner grows from its opposite: NE is +x and −y. */
const GROWS: Readonly<Record<Corner, BoardPoint>> = { nw: { x: -1, y: -1 }, ne: { x: 1, y: -1 }, sw: { x: -1, y: 1 }, se: { x: 1, y: 1 } }

/** A box with one corner dragged to a point, the opposite corner held. */
export const resizeBox = (box: Box, corner: Corner, to: BoardPoint): Box => {
  const corners = cornersOf(box)
  return normalizeBox(corners[OPPOSITE[corner]], to)
}

/** Shift on a resize or a group scale: the box keeps its own ratio,
 *  anchored at the corner opposite the dragged one. The axis whose
 *  change is the larger, relative to the side it changes — grown or
 *  shrunk, so a drag straight inward along one side shrinks the box —
 *  drives; the other follows the ratio. A drag pulled through the anchor
 *  flips the box, as without shift; a box with no area has no ratio to
 *  keep. */
export const keepAspect = (box: Box, corner: Corner, to: BoardPoint): Box => {
  const anchor = cornersOf(box)[OPPOSITE[corner]]
  if (box.w === 0 || box.h === 0) return normalizeBox(anchor, to)
  const dx = to.x - anchor.x
  const dy = to.y - anchor.y
  const ratio = box.w / box.h
  const byX = Math.abs(Math.abs(dx) - box.w) / box.w >= Math.abs(Math.abs(dy) - box.h) / box.h
  const w = byX ? Math.abs(dx) : Math.abs(dy) * ratio
  const h = byX ? Math.abs(dx) / ratio : Math.abs(dy)
  const sx = dx === 0 ? GROWS[corner].x : Math.sign(dx)
  const sy = dy === 0 ? GROWS[corner].y : Math.sign(dy)
  return { x: sx > 0 ? anchor.x : anchor.x - w, y: sy > 0 ? anchor.y : anchor.y - h, w, h }
}

/** The points on an arrow that are the hand's own. An auto-routed arrow's
 *  are the daemon's, recomputed around the shapes on every patch that moves
 *  one, so a move or a scale carries nothing of them. */
const ownPoints = (
  shape: Extract<BoardShape, { kind: "arrow" }>,
): readonly BoardPoint[] | undefined => (shape.route === "auto" ? undefined : shape.points)

/** What moving a shape by (dx, dy) sets: boxes, text and an evidence card
 *  move by their origin; a path by every point; an arrow or line by its point anchors —
 *  one held at both ends by shapes has nothing of its own to move. */
export const moveOp = (shape: BoardShape, dx: number, dy: number): BoardOp | undefined => {
  if (dx === 0 && dy === 0) return undefined
  const shift = (anchor: BoardAnchor): BoardAnchor =>
    typeof anchor === "string" ? anchor : { x: anchor.x + dx, y: anchor.y + dy }
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
    case "text":
    case "html":
    case "file":
    case "mermaid":
      return { op: "set", id: shape.id, fields: { x: shape.x + dx, y: shape.y + dy } }
    case "path":
      return {
        op: "set",
        id: shape.id,
        fields: { points: shape.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) },
      }
    case "arrow": {
      if (typeof shape.from === "string" && typeof shape.to === "string" && ownPoints(shape) === undefined) return undefined
      return {
        op: "set",
        id: shape.id,
        fields: {
          from: shift(shape.from),
          to: shift(shape.to),
          ...(shape.points === undefined
            ? {}
            : { points: shape.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) }),
        },
      }
    }
    case "line": {
      if (typeof shape.from === "string" && typeof shape.to === "string") return undefined
      return { op: "set", id: shape.id, fields: { from: shift(shape.from), to: shift(shape.to) } }
    }
  }
}

/** The shape moved, as the drawing would show it — the preview's reading
 *  of `moveOp`. */
export const movedShape = (shape: BoardShape, dx: number, dy: number): BoardShape => {
  const op = moveOp(shape, dx, dy)
  return op === undefined || op.op !== "set" ? shape : ({ ...shape, ...op.fields } as BoardShape)
}

/** A hand-routed self-loop has one bound owner. Its control points belong to
 *  that box's local drawing when the box moves; ordinary and auto edges keep
 *  their existing independent routes. */
const followsMovedBox = (shape: BoardShape, ids: ReadonlySet<string>): boolean =>
  shape.kind === "arrow" && shape.route === "hand" && shape.points !== undefined &&
  typeof shape.from === "string" && shape.from === shape.to && ids.has(shape.from)

/** The selection nudged by one step: one set per shape that can move. */
export const nudgeOps = (shapes: readonly BoardShape[], ids: ReadonlySet<string>, dx: number, dy: number): BoardOp[] =>
  shapes.flatMap((shape) => {
    if (!ids.has(shape.id) && !followsMovedBox(shape, ids)) return []
    const op = moveOp(shape, dx, dy)
    return op === undefined ? [] : [op]
  })

/** The selection duplicated: fresh ids, offset, anchors between duplicated
 *  shapes re-pointed at the copies, a link never copied (a shape stands for
 *  one session). One patch of adds, then the copies selected. */
export const duplicateOps = (
  shapes: readonly BoardShape[],
  ids: ReadonlySet<string>,
  id: () => string = newShapeId,
): { ops: BoardOp[]; ids: string[] } => {
  if (shapes.some((shape) => ids.has(shape.id) && shape.kind === "mermaid")) {
    throw new Error("Older Mermaid blocks cannot be duplicated as editable shapes.")
  }
  const copies = new Map<string, string>()
  for (const shape of shapes) if (ids.has(shape.id)) copies.set(shape.id, id())
  /* A group duplicated whole or in part is a fresh group of the copies;
     a lone copy is no group. */
  const copiedPerGroup = new Map<string, number>()
  for (const shape of shapes) {
    if (copies.has(shape.id) && shape.group !== undefined) copiedPerGroup.set(shape.group, (copiedPerGroup.get(shape.group) ?? 0) + 1)
  }
  const regrouped = new Map([...copiedPerGroup].filter(([, copied]) => copied > 1).map(([group]) => [group, id()]))
  const anchor = (held: BoardAnchor): BoardAnchor =>
    typeof held === "string"
      ? (copies.get(held) ?? held)
      : { x: held.x + DUPLICATE_OFFSET.x, y: held.y + DUPLICATE_OFFSET.y }
  const ops: BoardOp[] = shapes.flatMap((shape) => {
    const copy = copies.get(shape.id)
    if (copy === undefined) return []
    const { link: _link, group, ...bare } = shape
    let made: BoardShape
    switch (bare.kind) {
      case "rect":
      case "ellipse":
      case "diamond":
      case "text":
      case "html":
      case "file":
      case "mermaid":
        made = { ...bare, id: copy, x: bare.x + DUPLICATE_OFFSET.x, y: bare.y + DUPLICATE_OFFSET.y }
        break
      case "path":
        made = {
          ...bare,
          id: copy,
          points: bare.points.map((point) => ({ x: point.x + DUPLICATE_OFFSET.x, y: point.y + DUPLICATE_OFFSET.y })),
        }
        break
      case "arrow":
        made = {
          ...bare,
          id: copy,
          from: anchor(bare.from),
          to: anchor(bare.to),
          ...(bare.points === undefined
            ? {}
            : {
                points: bare.points.map((point) => ({
                  x: point.x + DUPLICATE_OFFSET.x,
                  y: point.y + DUPLICATE_OFFSET.y,
                })),
              }),
        }
        break
      case "line":
        made = { ...bare, id: copy, from: anchor(bare.from), to: anchor(bare.to) }
        break
    }
    const fresh = group === undefined ? undefined : regrouped.get(group)
    return [{ op: "add", shape: fresh === undefined ? made : { ...made, group: fresh } }]
  })
  return { ops, ids: [...copies.values()] }
}

/** The extent of some shapes: boxes by their box, text by its wrapped
 *  footprint, paths by their points, connectors by their route and label. */
export const extentOf = (world: PenWorld, ids: ReadonlySet<string>): Box | undefined => {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const take = (x: number, y: number) => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  for (const shape of world.shapes) {
    if (!ids.has(shape.id)) continue
    switch (shape.kind) {
      case "rect":
      case "ellipse":
      case "diamond":
      case "html":
      case "file":
      case "mermaid":
        take(shape.x, shape.y)
        take(shape.x + shape.w, shape.y + shape.h)
        break
      case "text": {
        const bounds = boardShapeBounds(shape)
        if (bounds !== undefined) {
          take(bounds.x0, bounds.y0)
          take(bounds.x1, bounds.y1)
        }
        break
      }
      case "path":
        for (const point of shape.points) take(point.x, point.y)
        break
      case "arrow":
      case "line": {
        const ends = world.ends(shape)
        if (ends === undefined) break
        const route = renderedArrowRoute(shape, ends.from, ends.to)
        for (const point of route) take(point.x, point.y)
        const label = connectorLabelBounds(shape, route, world.shapes)
        if (label !== undefined) {
          take(label.x0, label.y0)
          take(label.x1, label.y1)
        }
        break
      }
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return undefined
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) }
}

const overlaps = (a: Box, b: Box): boolean =>
  a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y

/** The shapes a marquee touches — any overlap, Excalidraw's reading. */
export const marqueeHits = (world: PenWorld, band: Box): string[] =>
  world.shapes
    .filter((shape) => {
      const extent = extentOf(world, new Set([shape.id]))
      return extent !== undefined && overlaps(extent, band)
    })
    .map((shape) => shape.id)

/** A group scaled from one box to another: every shape's geometry mapped
 *  through the same affine — boxes by their corners, text by its origin,
 *  paths by every point, lines by their point anchors. */
export const scaleOps = (world: PenWorld, ids: ReadonlySet<string>, from: Box, to: Box): BoardOp[] => {
  const sx = from.w === 0 ? 1 : to.w / from.w
  const sy = from.h === 0 ? 1 : to.h / from.h
  const map = (point: BoardPoint): BoardPoint => ({ x: to.x + (point.x - from.x) * sx, y: to.y + (point.y - from.y) * sy })
  const anchor = (held: BoardAnchor): BoardAnchor => (typeof held === "string" ? held : map(held))
  return world.shapes.flatMap((shape): BoardOp[] => {
    if (!ids.has(shape.id)) return []
    switch (shape.kind) {
      case "rect":
      case "ellipse":
      case "diamond":
      case "html":
      case "file": {
        const origin = map({ x: shape.x, y: shape.y })
        return [{ op: "set", id: shape.id, fields: { x: origin.x, y: origin.y, w: shape.w * sx, h: shape.h * sy } }]
      }
      case "mermaid": {
        /* A diagram's box has room inside it or the decoder refuses it:
           never flipped, never under one board unit. */
        const a = map({ x: shape.x, y: shape.y })
        const b = map({ x: shape.x + shape.w, y: shape.y + shape.h })
        return [{ op: "set", id: shape.id, fields: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(1, Math.abs(b.x - a.x)), h: Math.max(1, Math.abs(b.y - a.y)) } }]
      }
      case "text": {
        const origin = map({ x: shape.x, y: shape.y })
        return [{ op: "set", id: shape.id, fields: { x: origin.x, y: origin.y } }]
      }
      case "path":
        return [{ op: "set", id: shape.id, fields: { points: shape.points.map(map) } }]
      case "arrow":
        if (typeof shape.from === "string" && typeof shape.to === "string" && ownPoints(shape) === undefined) return []
        return [
          {
            op: "set",
            id: shape.id,
            fields: {
              from: anchor(shape.from),
              to: anchor(shape.to),
              ...(shape.points === undefined ? {} : { points: shape.points.map(map) }),
            },
          },
        ]
      case "line":
        if (typeof shape.from === "string" && typeof shape.to === "string") return []
        return [{ op: "set", id: shape.id, fields: { from: anchor(shape.from), to: anchor(shape.to) } }]
    }
  })
}

/* ————— the gesture ————— */

export type Gesture = (
  | { kind: "idle" }
  | { kind: "pan"; from: BoardPoint }
  | { kind: "box"; tool: "rect" | "ellipse" | "diamond"; from: BoardPoint; to: BoardPoint; shift: boolean }
  | {
      kind: "line"
      tool: "arrow" | "line"
      from: BoardPoint
      fromShape?: string
      to: BoardPoint
      toShape?: string
      shift: boolean
    }
  /** Ink in flight. `pen` marks a Pencil's press: in an ink tool the pen
   *  always inks, so a still press of it is a dot where a finger's or a
   *  mouse's is a pick. */
  | { kind: "stroke"; points: BoardPoint[]; pen: boolean }
  /** The text tool's press: where it landed, so a still one on a shape
   *  picks it and one on the bare sheet places the editor. */
  | { kind: "text"; from: BoardPoint }
  | { kind: "erase"; ids: string[] }
  | { kind: "move"; ids: readonly string[]; pressed: string; from: BoardPoint; to: BoardPoint; additive: boolean }
  /** A corner handle dragged. `grab` is the handle's point less the press:
   *  a handle is grabbed anywhere in its zone (BD-10), and the corner
   *  follows the pointer's travel from there rather than jumping to it.
   *  `from` is the press, so a handle pressed and let go without travel
   *  changes nothing. */
  | { kind: "resize"; id: string; corner: Corner; box: Box; from: BoardPoint; to: BoardPoint; grab: BoardPoint; shift: boolean }
  /** One waypoint of a routed arrow dragged: from here the route is the
   *  hand's own, and the daemon stops re-routing it. */
  | { kind: "waypoint"; id: string; index: number; points: readonly BoardPoint[]; from: BoardPoint; to: BoardPoint; grab: BoardPoint }
  /** A drag on empty space with the select tool: the rubber band. */
  | { kind: "marquee"; from: BoardPoint; to: BoardPoint }
  /** A corner of a multi-selection's box dragged: the group scales. */
  | { kind: "group"; ids: readonly string[]; corner: Corner; box: Box; from: BoardPoint; to: BoardPoint; grab: BoardPoint; shift: boolean }
  /** One end of the selected arrow or line dragged (BD-08). It stays bound
   *  until the pointer has travelled `slop` board units from the press (the
   *  pointer's END_SLOP_PX on screen); from then on the end stands at `to`,
   *  and `target` is the shape it would bind to there, if any. `refused`
   *  while `to` is over the shape the other end holds: the release will
   *  leave the arrow as it is, so it is drawn as it is. */
  | {
      kind: "endpoint"
      id: string
      end: End
      from: BoardPoint
      to: BoardPoint
      grab: BoardPoint
      slop: number
      detached: boolean
      target?: string
      refused?: true
    }
) & { snap?: { from?: BoardPoint; to: BoardPoint; guides: readonly SnapGuide[]; bypass: boolean } }

export const IDLE: Gesture = { kind: "idle" }

/** What a finished gesture asks the canvas to do. `pan` is handled by the
 *  canvas mid-gesture (it is the camera, not the board); the rest is one
 *  patch, a selection, or an editor to open. */
export type PenEffect =
  | { kind: "patch"; ops: BoardOp[]; select?: string[] }
  | { kind: "select"; ids: string[] }
  | { kind: "edit"; at: BoardPoint }
  | { kind: "none" }

export type PenWorld = {
  readonly shapes: readonly BoardShape[]
  readonly selection: ReadonlySet<string>
  readonly ends: (line: LineShape) => Ends | undefined
  /** How near a line the pointer must come to be on it, in board units:
   *  the canvas gives `reachFor` the pointer at its camera's scale (BD-10).
   *  Unsaid, a mouse's at 100 %. */
  readonly reach?: number
  /** How far, in board units, a handle must travel before its press is a
   *  drag: the canvas gives `slopAt` its camera's scale. Unsaid, CLICK_SLOP
   *  (the slop at 100 %). */
  readonly slop?: number
  /** Candidate bounds are captured once per board revision, outside the
   *  pointer frame. Unsaid in pure pen tests means no alignment snapping. */
  readonly snap?: { readonly targets: readonly SnapTarget[]; readonly scale: number }
}

/** The original extent of a selected move, from the board revision's cached
 * candidate bounds. Excluded ids never act as their own guides. */
const snapExtent = (targets: readonly SnapTarget[], ids: readonly string[]): Box | undefined => {
  const selected = new Set(ids)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const target of targets) {
    if (!selected.has(target.id)) continue
    x0 = Math.min(x0, target.x)
    y0 = Math.min(y0, target.y)
    x1 = Math.max(x1, target.x + target.w)
    y1 = Math.max(y1, target.y + target.h)
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : undefined
}

const snapped = (at: BoardPoint, delta: BoardPoint, guides: readonly SnapGuide[], bypass: boolean) => ({
  to: { x: at.x + delta.x, y: at.y + delta.y }, guides, bypass,
})

/** A square or aspect-held resize has one degree of freedom. Match the edge
 * the constrained box actually draws, then choose one axis; showing two
 * independent guides would promise an alignment the ratio cannot keep. */
const constrainedSnap = (
  anchor: BoardPoint,
  point: BoardPoint,
  box: Box,
  ratio: number,
  targets: readonly SnapTarget[],
  scale: number,
  excluded: ReadonlySet<string>,
  bypass: boolean,
) => {
  if (!(ratio > 0) || !Number.isFinite(ratio)) return undefined
  const sx = point.x < anchor.x ? -1 : 1
  const sy = point.y < anchor.y ? -1 : 1
  const corner = { x: anchor.x + sx * box.w, y: anchor.y + sy * box.h }
  const match = snapPoint(corner, box, targets, scale, excluded, bypass)
  const x = match.guides.find((guide) => guide.axis === "x")
  const y = match.guides.find((guide) => guide.axis === "y")
  const axis = x !== undefined && (y === undefined || Math.abs(match.delta.x) <= Math.abs(match.delta.y)) ? "x" : y === undefined ? undefined : "y"
  if (axis === undefined) return { to: point, guides: [], bypass }
  const width = axis === "x" ? Math.abs(corner.x + match.delta.x - anchor.x) : Math.abs(corner.y + match.delta.y - anchor.y) * ratio
  const height = width / ratio
  return { to: { x: anchor.x + sx * width, y: anchor.y + sy * height }, guides: axis === "x" ? [x!] : [y!], bypass }
}

/** The shape under a point, as far as the world's pointer reaches. */
export const hitIn = (world: PenWorld, at: BoardPoint): BoardShape | undefined => hitShape(world.shapes, at, world.ends, world.reach)

export type Press = {
  readonly at: BoardPoint
  readonly shift: boolean
  /** What pressed, as the PointerEvent names it; a mouse when unsaid. */
  readonly pointerType?: Pointer
  /** A handle under the pointer, when the canvas drew one there. */
  readonly handle?: { id: string; corner: Corner }
  /** A corner of the multi-selection's box under the pointer. */
  readonly group?: Corner
  /** A waypoint handle of the one selected arrow under the pointer. */
  readonly waypoint?: { id: string; index: number }
  /** An end handle of the one selected arrow or line under the pointer. */
  readonly endpoint?: { id: string; end: End }
}

/** Which end of a line. */
export type End = "from" | "to"
const OTHER_END: Readonly<Record<End, End>> = { from: "to", to: "from" }

/** The line whose ends wear handles (BD-08): the one selected shape, when
 *  it is an arrow or a line. */
export const endpointLineOf = (shapes: readonly BoardShape[], selection: ReadonlySet<string>): LineShape | undefined => {
  const only = onlySelected(shapes, selection)
  return only !== undefined && isLine(only) ? only : undefined
}

/** The one selected shape, when exactly one is selected. */
const onlySelected = (shapes: readonly BoardShape[], selection: ReadonlySet<string>): BoardShape | undefined =>
  selection.size === 1 ? shapes.find((shape) => selection.has(shape.id)) : undefined

/** The line `line` and every line bound to it, or to a line bound to it:
 *  binding `line`'s end to one of them would make a loop that resolves to
 *  nothing. One pass per link of the chain. */
const boundTo = (shapes: readonly BoardShape[], line: string): ReadonlySet<string> => {
  const bound = new Set([line])
  for (let grew = true; grew; ) {
    grew = false
    for (const shape of shapes) {
      if (bound.has(shape.id) || !isLine(shape)) continue
      if ([shape.from, shape.to].some((anchor) => typeof anchor === "string" && bound.has(anchor))) {
        bound.add(shape.id)
        grew = true
      }
    }
  }
  return bound
}

/** What an end of `line` would bind to at `at` (BD-08): the shape under
 *  it — the line itself and any line bound to it left out — or the bare
 *  sheet; `refused` when the shape is the one the other end is bound to.
 *  `line` is undefined for a line still being drawn, whose other end is
 *  `other`. */
export type BindAt = { readonly kind: "shape"; readonly id: string } | { readonly kind: "sheet" } | { readonly kind: "refused" }
export const bindAt = (world: PenWorld, at: BoardPoint, line: string | undefined, other: BoardAnchor | undefined): BindAt => {
  const loops = line === undefined ? undefined : boundTo(world.shapes, line)
  const under = hitIn(loops === undefined ? world : { ...world, shapes: world.shapes.filter((shape) => !loops.has(shape.id)) }, at)
  if (under === undefined) return { kind: "sheet" }
  return typeof other === "string" && other === under.id ? { kind: "refused" } : { kind: "shape", id: under.id }
}

/** The arrow whose waypoints wear handles: the one selected shape, when it
 *  is an arrow that carries a route of its own. Both an auto-routed arrow
 *  and one already the hand's own are grabbable. */
export const waypointArrowOf = (
  shapes: readonly BoardShape[],
  selection: ReadonlySet<string>,
): Extract<BoardShape, { kind: "arrow" }> | undefined => {
  const only = onlySelected(shapes, selection)
  return only?.kind === "arrow" && only.points !== undefined && only.points.length > 0 ? only : undefined
}

/** The arrow's points with one of them moved — what the drag paints and,
 *  at the up, what the `set` carries. */
const movedWaypoints = (
  gesture: Extract<Gesture, { kind: "waypoint" }>,
  to: BoardPoint,
): BoardPoint[] => gesture.points.map((point, index) => (index === gesture.index ? to : point))

/** Where a handle stands for a pointer at `at`: the press's offset from
 *  the handle kept. */
const grabbed = (gesture: { readonly grab: BoardPoint }, at: BoardPoint): BoardPoint => ({ x: at.x + gesture.grab.x, y: at.y + gesture.grab.y })
const offset = (handle: BoardPoint, at: BoardPoint): BoardPoint => ({ x: handle.x - at.x, y: handle.y - at.y })

type HandleGesture = Extract<Gesture, { kind: "resize" | "waypoint" | "group" }>
type EndGesture = Extract<Gesture, { kind: "endpoint" }>

/** The endpoint gesture with the pointer at `at`: still bound until it has
 *  travelled its slop, then at the pointer, over what it would bind to. */
const endMoved = (gesture: EndGesture, world: PenWorld, at: BoardPoint): EndGesture => {
  const detached = gesture.detached || distance(gesture.from, at) >= gesture.slop
  if (!detached) return gesture
  const to = grabbed(gesture, at)
  const line = world.shapes.find((shape) => shape.id === gesture.id)
  const bind = bindAt(world, to, gesture.id, line !== undefined && isLine(line) ? line[OTHER_END[gesture.end]] : undefined)
  const { target: _target, refused: _refused, ...rest } = gesture
  const over = bind.kind === "shape" ? { target: bind.id } : bind.kind === "refused" ? { refused: true as const } : {}
  return { ...rest, to, detached, ...over }
}

/** The line with the dragged end where the gesture stands: bound to its
 *  target, or at the free point. An auto-routed arrow sheds its old route
 *  (it is routed again for where it now goes); so does one the release
 *  will hand to the router — between two shapes with no points and no say
 *  about its route, as the daemon reads it. A hand route keeps its
 *  points. */
const endRepointed = (line: LineShape, gesture: EndGesture): LineShape => {
  const moved = { ...line, [gesture.end]: gesture.target ?? gesture.to } as LineShape
  if (moved.kind !== "arrow") return moved
  if (moved.route === "auto") {
    const { points: _route, ...rest } = moved
    return rest
  }
  const routed = moved.route === undefined && moved.points === undefined && typeof moved.from === "string" && typeof moved.to === "string"
  return routed ? { ...moved, route: "auto" } : moved
}
/** The box a dragged corner makes with that corner at `to`, keeping the
 *  aspect under shift. */
const cornerDragged = (gesture: Extract<Gesture, { kind: "resize" | "group" }>, to: BoardPoint): Box =>
  gesture.shift ? keepAspect(gesture.box, gesture.corner, to) : resizeBox(gesture.box, gesture.corner, to)
/** Whether a handle's press, with the pointer at `at`, has stayed within the
 *  slop on SCREEN (BD-10): a tap sends nothing, but any drag the eye can see
 *  counts, however far the camera is zoomed in. */
const handleStill = (gesture: HandleGesture, world: PenWorld, at: BoardPoint): boolean =>
  distance(gesture.from, at) < (world.slop ?? CLICK_SLOP)
/** Where a standing handle's preview puts it: at the pointer once it has
 *  travelled, and where it stood until then, so what the drag shows is what
 *  the release commits. */
const previewHandle = (gesture: HandleGesture, world: PenWorld): BoardPoint => {
  const pointer = { x: gesture.to.x - gesture.grab.x, y: gesture.to.y - gesture.grab.y }
  return handleStill(gesture, world, pointer) ? grabbed(gesture, gesture.from) : gesture.snap?.to ?? gesture.to
}

/** Whether a press went anywhere: past the click slop it is a drag, under it a still press. */
export const traveled = (from: BoardPoint, to: BoardPoint): boolean => distance(from, to) >= CLICK_SLOP

const boxOf = (gesture: Extract<Gesture, { kind: "box" }>, to: BoardPoint): Box =>
  gesture.shift ? squareBox(gesture.snap?.from ?? gesture.from, to) : normalizeBox(gesture.snap?.from ?? gesture.from, to)

const lineEnd = (gesture: Extract<Gesture, { kind: "line" }>, to: BoardPoint): BoardPoint =>
  gesture.shift && gesture.fromShape === undefined ? snapAngle(gesture.from, to) : to

/** Pointer down: which gesture the tool starts. */
export const penDown = (tool: Tool, world: PenWorld, press: Press): Gesture => {
  const { at } = press
  switch (tool) {
    case "hand":
    /* The comment tool is the canvas's: a press on a shape opens the
       composer before the pen is asked; the bare sheet pans. */
    case "comment":
      return { kind: "pan", from: at }
    case "rect":
    case "ellipse":
    case "diamond":
      return { kind: "box", tool, from: at, to: at, shift: press.shift }
    case "arrow":
    case "line": {
      const under = hitIn(world, at)
      return {
        kind: "line",
        tool,
        from: at,
        to: at,
        shift: press.shift,
        ...(under === undefined ? {} : { fromShape: under.id }),
      }
    }
    case "path":
    case "smart":
      return { kind: "stroke", points: [at], pen: press.pointerType === "pen" }
    case "eraser": {
      const under = hitIn(world, at)
      return { kind: "erase", ids: under === undefined ? [] : [under.id] }
    }
    case "text":
      return { kind: "text", from: at }
    case "select": {
      if (press.group !== undefined && world.selection.size > 1) {
        const box = extentOf(world, world.selection)
        if (box !== undefined) {
          const corner = cornersOf(box)[press.group]
          return { kind: "group", ids: [...world.selection], corner: press.group, box, from: at, to: corner, grab: offset(corner, at), shift: press.shift }
        }
      }
      if (press.endpoint !== undefined) {
        const line = endpointLineOf(world.shapes, world.selection)
        const ends = line === undefined || line.id !== press.endpoint.id ? undefined : world.ends(line)
        if (line !== undefined && ends !== undefined) {
          const point = ends[press.endpoint.end]
          /* The slop is the pointer's, on screen: world.slop is CLICK_SLOP
             at the camera's scale, so the ratio carries the zoom. */
          const slop = ((world.slop ?? CLICK_SLOP) * END_SLOP_PX[press.pointerType ?? "mouse"]) / CLICK_SLOP
          return { kind: "endpoint", id: line.id, end: press.endpoint.end, from: at, to: point, grab: offset(point, at), slop, detached: false }
        }
      }
      if (press.waypoint !== undefined) {
        const arrow = waypointArrowOf(world.shapes, world.selection)
        const points = arrow?.points
        if (arrow !== undefined && points !== undefined && press.waypoint.index < points.length) {
          const point = points[press.waypoint.index]!
          return { kind: "waypoint", id: arrow.id, index: press.waypoint.index, points, from: at, to: point, grab: offset(point, at) }
        }
      }
      if (press.handle !== undefined) {
        const shape = world.shapes.find((candidate) => candidate.id === press.handle!.id)
        if (shape !== undefined && isResizable(shape)) {
          const box = { x: shape.x, y: shape.y, w: shape.w, h: shape.h }
          const corner = cornersOf(box)[press.handle.corner]
          return {
            kind: "resize",
            id: shape.id,
            corner: press.handle.corner,
            box,
            from: at,
            to: corner,
            grab: offset(corner, at),
            shift: press.shift,
          }
        }
      }
      const under = hitIn(world, at)
      /* Empty space under the select tool is the rubber band; the hand,
         the space bar and the middle button pan. */
      if (under === undefined) return { kind: "marquee", from: at, to: at }
      /* A press on a selected shape moves the whole selection; on another,
         just it. Shift keeps the press a toggle, never a move. */
      const ids = world.selection.has(under.id) && !press.shift ? [...world.selection] : withGroups(world.shapes, [under.id])
      return { kind: "move", ids, pressed: under.id, from: at, to: at, additive: press.shift }
    }
  }
}

/** Pointer move: the gesture advanced to a point. */
export const penMove = (gesture: Gesture, world: PenWorld, at: BoardPoint, shift?: boolean, bypass = false): Gesture => {
  switch (gesture.kind) {
    case "idle":
    case "pan":
    case "text":
      return gesture
    case "box": {
      const constrained = shift ?? gesture.shift
      const start = world.snap === undefined ? undefined : snapPoint(gesture.from, { ...gesture.from, w: 0, h: 0 }, world.snap.targets, world.snap.scale, new Set(), bypass)
      const anchor = start === undefined ? gesture.from : { x: gesture.from.x + start.delta.x, y: gesture.from.y + start.delta.y }
      const box = constrained ? squareBox(anchor, at) : normalizeBox(anchor, at)
      const match = world.snap === undefined || constrained ? undefined : snapPoint(at, box, world.snap.targets, world.snap.scale, new Set(), bypass)
      const snap = constrained && world.snap !== undefined
        ? constrainedSnap(anchor, at, box, 1, world.snap.targets, world.snap.scale, new Set(), bypass)
        : match === undefined ? undefined : snapped(at, match.delta, match.guides, bypass)
      const guides = ["x", "y"].flatMap((axis) => {
        const guide = snap?.guides.find((candidate) => candidate.axis === axis) ?? start?.guides.find((candidate) => candidate.axis === axis)
        return guide === undefined ? [] : [guide]
      })
      return { ...gesture, to: at, ...(shift === undefined ? {} : { shift }), ...(snap === undefined ? {} : { snap: { ...snap, from: anchor, guides } }) }
    }
    case "line": {
      /* The shape under the end is the one it would bind to, and is
         outlined; never the shape the line starts from (BD-08). */
      const bind = bindAt(world, at, undefined, gesture.fromShape)
      const { toShape: _old, ...rest } = gesture
      return {
        ...rest,
        to: at,
        ...(shift === undefined ? {} : { shift }),
        ...(bind.kind === "shape" ? { toShape: bind.id } : {}),
      }
    }
    case "endpoint":
      return endMoved(gesture, world, at)
    case "stroke":
      return { ...gesture, points: [...gesture.points, at] }
    case "erase": {
      const under = hitIn(world, at)
      return under === undefined || gesture.ids.includes(under.id)
        ? gesture
        : { ...gesture, ids: [...gesture.ids, under.id] }
    }
    case "move": {
      const origin = world.snap === undefined ? undefined : snapExtent(world.snap.targets, gesture.ids)
      const dx = at.x - gesture.from.x, dy = at.y - gesture.from.y
      const match = origin === undefined || world.snap === undefined ? undefined : snapBounds(
        { ...origin, x: origin.x + dx, y: origin.y + dy }, world.snap.targets, world.snap.scale, new Set(gesture.ids), bypass,
      )
      return { ...gesture, to: at, ...(match === undefined ? {} : { snap: snapped(at, match.delta, match.guides, bypass) }) }
    }
    case "waypoint":
      return { ...gesture, to: grabbed(gesture, at) }
    case "resize":
    case "group": {
      const point = grabbed(gesture, at)
      const held = { ...gesture, to: point, ...(shift === undefined ? {} : { shift }) }
      const box = cornerDragged(held, point)
      const match = world.snap === undefined || held.shift ? undefined : snapPoint(
        point, box, world.snap.targets, world.snap.scale, new Set(gesture.kind === "resize" ? [gesture.id] : gesture.ids), bypass,
      )
      const excluded = new Set(gesture.kind === "resize" ? [gesture.id] : gesture.ids)
      const snap = held.shift && world.snap !== undefined
        ? constrainedSnap(cornersOf(gesture.box)[OPPOSITE[gesture.corner]], point, box, gesture.box.w / gesture.box.h, world.snap.targets, world.snap.scale, excluded, bypass)
        : match === undefined ? undefined : snapped(point, match.delta, match.guides, bypass)
      return { ...held, ...(snap === undefined ? {} : { snap }) }
    }
    case "marquee":
      return { ...gesture, to: at }
  }
}

/** Modifier keys can change while a captured pointer stands still. Revisit
 * the last raw point so the preview, guides and release all tell one story. */
export const penResnap = (gesture: Gesture, world: PenWorld, bypass: boolean): Gesture => {
  switch (gesture.kind) {
    case "box":
      return penMove(gesture, world, gesture.to, gesture.shift, bypass)
    case "move":
      return penMove(gesture, world, gesture.to, undefined, bypass)
    case "resize":
    case "group":
      return penMove(gesture, world, { x: gesture.to.x - gesture.grab.x, y: gesture.to.y - gesture.grab.y }, gesture.shift, bypass)
    default:
      return gesture
  }
}

/** A still press on a shape: it and every member of its group become the
 *  selection. Under the select tool, a press on what is already picked —
 *  the whole group, or the one member a double press picked — has nothing
 *  to say; a drawing tool holds no selection of its own (picking the tool
 *  clears it), so its pick is always said. */
const pickOf = (tool: Tool, world: PenWorld, id: string): PenEffect => {
  const ids = withGroups(world.shapes, [id])
  const isPicked =
    (world.selection.size === 1 && world.selection.has(id)) ||
    (world.selection.size === ids.length && ids.every((member) => world.selection.has(member)))
  return tool === "select" && isPicked ? { kind: "none" } : { kind: "select", ids }
}

/** A double press on a shape (BD-22): inside a group, until that member is
 *  the selection alone, it picks the member; after that, and on a shape in
 *  no group, it opens the editor. */
export const doublePressOf = (world: PenWorld, shape: BoardShape): { kind: "select"; ids: string[] } | { kind: "edit" } =>
  shape.group !== undefined && !(world.selection.size === 1 && world.selection.has(shape.id))
    ? { kind: "select", ids: [shape.id] }
    : { kind: "edit" }

/** Whether a stroke stayed within the click slop of where it landed: a
 *  finger's tap reports a move or two, and is still a tap. */
const stillStroke = (points: readonly BoardPoint[], at: BoardPoint): boolean => {
  const first = points[0]
  return first !== undefined && !traveled(first, at) && points.every((point) => !traveled(first, point))
}

/** The shape a still press landed on, when the standing gesture is one
 *  that picks at its up: a plain press under the select tool, or a mouse's
 *  or a finger's still stroke (the pen in an ink tool is a dot). The one
 *  reading of "still" the canvas shares with `penUp`, so what it opens (a
 *  file card, DK-04) is what the pen would have picked. */
export const stillPressedShape = (gesture: Gesture, world: PenWorld, at: BoardPoint): BoardShape | undefined => {
  switch (gesture.kind) {
    case "move":
      return gesture.additive || traveled(gesture.from, at) ? undefined : world.shapes.find((shape) => shape.id === gesture.pressed)
    case "stroke":
      return gesture.pen || !stillStroke(gesture.points, at) ? undefined : hitIn(world, gesture.points[0]!)
    default:
      return undefined
  }
}

/** Pointer up: the one thing the gesture was worth. */
export const penUp = (
  tool: Tool,
  gesture: Gesture,
  world: PenWorld,
  at: BoardPoint,
  id: () => string = newShapeId,
): PenEffect => {
  switch (gesture.kind) {
    case "idle":
    case "pan":
      return { kind: "none" }
    case "text": {
      /* A still press on a shape picks it (BD-04). Elsewhere the text tool
         places with a click: the add happens when the editor commits, so
         an abandoned editor costs the board nothing. */
      const under = traveled(gesture.from, at) ? undefined : hitIn(world, gesture.from)
      return under === undefined ? { kind: "edit", at } : pickOf(tool, world, under.id)
    }
    case "box": {
      /* A still press on a shape picks it (BD-04); on empty sheet it places
         the default box. */
      const still = !traveled(gesture.from, at)
      const under = still ? hitIn(world, gesture.from) : undefined
      if (under !== undefined) return pickOf(tool, world, under.id)
      const raw = still ? { x: gesture.from.x, y: gesture.from.y, ...DEFAULT_BOX } : boxOf(gesture, gesture.snap?.to ?? at)
      const match = still && world.snap !== undefined ? snapBounds(raw, world.snap.targets, world.snap.scale, new Set(), gesture.snap?.bypass ?? false) : undefined
      const box = match === undefined ? raw : { ...raw, x: raw.x + match.delta.x, y: raw.y + match.delta.y }
      const made = id()
      return { kind: "patch", ops: [{ op: "add", shape: { id: made, kind: gesture.tool, ...box } }], select: [made] }
    }
    case "line": {
      if (!traveled(gesture.from, at)) return gesture.fromShape === undefined ? { kind: "none" } : pickOf(tool, world, gesture.fromShape)
      const under = hitIn(world, at)
      const from: BoardAnchor = gesture.fromShape ?? gesture.from
      const to: BoardAnchor = under?.id ?? lineEnd(gesture, at)
      /* A line from a shape to itself is no line. */
      if (typeof from === "string" && from === to) return { kind: "none" }
      const made = id()
      return { kind: "patch", ops: [{ op: "add", shape: { id: made, kind: gesture.tool, from, to } }], select: [made] }
    }
    case "stroke": {
      if (stillStroke(gesture.points, at)) {
        const first = gesture.points[0]!
        /* The pen in an ink tool always inks: its still press is a dot
           (BD-04). A finger's or a mouse's picks the shape under it, and
           on empty sheet is nothing. */
        if (gesture.pen) return { kind: "patch", ops: [{ op: "add", shape: { id: id(), kind: "path", points: [first, at] } }] }
        const under = stillPressedShape(gesture, world, at)
        return under === undefined ? { kind: "none" } : pickOf(tool, world, under.id)
      }
      const points = simplifyPath([...gesture.points, at])
      if (points.length < 2) return { kind: "none" }
      const made = id()
      return {
        kind: "patch",
        ops: [{ op: "add", shape: tool === "smart" ? recognizeSmartStroke(points, made) : { id: made, kind: "path", points } }],
      }
    }
    case "erase": {
      const under = hitIn(world, at)
      const ids = under === undefined || gesture.ids.includes(under.id) ? gesture.ids : [...gesture.ids, under.id]
      return ids.length === 0 ? { kind: "none" } : { kind: "patch", ops: ids.map((erased) => ({ op: "remove", id: erased })) }
    }
    case "move": {
      if (!traveled(gesture.from, at)) {
        /* A still press is a pick: shift toggles the shape in the selection,
           plain makes it the selection. */
        if (gesture.additive) {
          const ids = new Set(world.selection)
          const members = withGroups(world.shapes, [gesture.pressed])
          const isPicked = ids.has(gesture.pressed)
          for (const member of members) {
            if (isPicked) ids.delete(member)
            else ids.add(member)
          }
          return { kind: "select", ids: [...ids] }
        }
        return pickOf(tool, world, gesture.pressed)
      }
      const end = gesture.snap?.to ?? at
      const dx = end.x - gesture.from.x
      const dy = end.y - gesture.from.y
      const ops = nudgeOps(world.shapes, new Set(gesture.ids), dx, dy)
      return ops.length === 0 ? { kind: "none" } : { kind: "patch", ops }
    }
    /* A handle pressed and let go where it was pressed is a tap, not a
       drag: nothing changes, so nothing is sent and nothing lands on the
       undo stack (BD-10: a handle's zone is wide enough to be tapped by
       a hand that meant no resize). */
    case "resize": {
      if (handleStill(gesture, world, at)) return { kind: "none" }
      const fields = cornerDragged(gesture, gesture.snap?.to ?? grabbed(gesture, at))
      const shape = world.shapes.find((candidate) => candidate.id === gesture.id)
      return { kind: "patch", ops: [{ op: "set", id: gesture.id, fields: shape?.kind === "mermaid" ? roomed(fields) : fields }] }
    }
    case "waypoint": {
      if (handleStill(gesture, world, at)) return { kind: "none" }
      /* A grabbed waypoint hands the route to the person: the points are
         theirs from here, and the daemon leaves the arrow alone. */
      return {
        kind: "patch",
        ops: [{ op: "set", id: gesture.id, fields: { points: movedWaypoints(gesture, grabbed(gesture, at)), route: "hand" } }],
      }
    }
    case "endpoint": {
      /* A press that never travelled past the slop only picks: the arrow is
         already the selection, so nothing changes (BD-08). */
      const standing = endMoved(gesture, world, at)
      /* Onto the shape the other end holds: refused, the arrow unchanged. */
      if (!standing.detached || standing.refused) return { kind: "none" }
      const line = world.shapes.find((shape) => shape.id === gesture.id)
      if (line === undefined || !isLine(line)) return { kind: "none" }
      const anchor: BoardAnchor = standing.target ?? standing.to
      if (typeof anchor === "string" && anchor === line[gesture.end]) return { kind: "none" }
      return { kind: "patch", ops: [{ op: "set", id: line.id, fields: { [gesture.end]: anchor } }] }
    }
    case "marquee": {
      /* A still press on empty space clears the selection; a band takes
         what it touches. */
      if (!traveled(gesture.from, at)) return world.selection.size === 0 ? { kind: "none" } : { kind: "select", ids: [] }
      return { kind: "select", ids: withGroups(world.shapes, marqueeHits(world, normalizeBox(gesture.from, at))) }
    }
    case "group": {
      if (handleStill(gesture, world, at)) return { kind: "none" }
      const to = cornerDragged(gesture, gesture.snap?.to ?? grabbed(gesture, at))
      const ops = scaleOps(world, new Set(gesture.ids), gesture.box, to)
      return ops.length === 0 ? { kind: "none" } : { kind: "patch", ops }
    }
  }
}

/** The gestures that edit shapes the board holds: while one stands, its
 *  preview IS those shapes, under their own ids, at the live geometry
 *  (BD-06) — drawn solid, with their lines following. Every other preview
 *  is a shape still to be made, drawn dashed. */
export const isLiveEdit = (gesture: Gesture): gesture is Extract<Gesture, { kind: "move" | "resize" | "group" | "waypoint" | "endpoint" }> =>
  gesture.kind === "move" || gesture.kind === "resize" || gesture.kind === "group" || gesture.kind === "waypoint" || gesture.kind === "endpoint"

/** A diagram's box always has room inside it: a drag that closes it
 *  leaves one board unit, so the decoder never refuses the drag (BD-53). */
const roomed = (box: Box): Box => ({ ...box, w: Math.max(1, box.w), h: Math.max(1, box.h) })

/** Shift on a group resize: the box stays square from the held corner. */
const squareResizeBox = (box: Box, corner: Corner, to: BoardPoint): Box => {
  const corners = cornersOf(box)
  const opposite: Record<Corner, Corner> = { nw: "se", ne: "sw", sw: "ne", se: "nw" }
  return squareBox(corners[opposite[corner]], to)
}

/** The shape a standing gesture's end would bind to, outlined on the
 *  sheet (BD-08): a re-pointed end's target, or a new line's. */
export const bindTargetOf = (gesture: Gesture): string | undefined =>
  gesture.kind === "endpoint" ? gesture.target : gesture.kind === "line" ? gesture.toShape : undefined

/** Pointer cancelled — Esc mid-drag: the gesture ends and its release
 *  sends nothing. */
export const penCancel = (_gesture: Gesture): Gesture => IDLE

/** The preview a gesture paints while it stands: the shape as it would be
 *  added (id "preview"), or the selection moved, the box resized, the group
 *  scaled, the route re-pointed (each under its own id). Nothing for a
 *  pick, a pan or an erase (the erase dims what it will take, by id). */
export const previewOf = (gesture: Gesture, world: PenWorld): BoardShape[] => {
  switch (gesture.kind) {
    case "box":
      return [{ id: "preview", kind: gesture.tool, ...boxOf(gesture, gesture.snap?.to ?? gesture.to) }]
    case "line":
      return [
        {
          id: "preview",
          kind: gesture.tool,
          from: gesture.fromShape ?? gesture.from,
          to: gesture.toShape ?? lineEnd(gesture, gesture.to),
        },
      ]
    case "stroke":
      return [{ id: "preview", kind: "path", points: gesture.points }]
    case "move": {
      if (!traveled(gesture.from, gesture.to)) return []
      const end = gesture.snap?.to ?? gesture.to
      const dx = end.x - gesture.from.x
      const dy = end.y - gesture.from.y
      const selected = new Set(gesture.ids)
      const moving = [...gesture.ids, ...world.shapes.filter(shape => !selected.has(shape.id) && followsMovedBox(shape, selected)).map(shape => shape.id)]
      return moving.flatMap((moved) => {
        const shape = world.shapes.find((candidate) => candidate.id === moved)
        if (shape === undefined || moveOp(shape, dx, dy) === undefined) return []
        return [movedShape(shape, dx, dy)]
      })
    }
    case "waypoint": {
      const shape = world.shapes.find((candidate) => candidate.id === gesture.id)
      if (shape === undefined || shape.kind !== "arrow") return []
      /* Drawn as the hand's own already: what the drag shows is what the
         `set` at the up will make it. */
      return [{ ...shape, points: movedWaypoints(gesture, previewHandle(gesture, world)), route: "hand" }]
    }
    case "endpoint": {
      const shape = world.shapes.find((candidate) => candidate.id === gesture.id)
      if (shape === undefined || !isLine(shape)) return []
      /* Still bound, or over the shape the other end holds (refused): the
         arrow as it stands, which is what the release leaves. */
      return [gesture.detached && gesture.refused === undefined ? endRepointed(shape, gesture) : shape]
    }
    case "resize": {
      const shape = world.shapes.find((candidate) => candidate.id === gesture.id)
      if (shape === undefined || !isResizable(shape)) return []
      const box = cornerDragged(gesture, previewHandle(gesture, world))
      return [{ ...shape, ...(shape.kind === "mermaid" ? roomed(box) : box) }]
    }
    case "group": {
      const to = cornerDragged(gesture, previewHandle(gesture, world))
      const ops = scaleOps(world, new Set(gesture.ids), gesture.box, to)
      return ops.flatMap((op) => {
        const shape = world.shapes.find((candidate) => op.op === "set" && candidate.id === op.id)
        return shape === undefined || op.op !== "set" ? [] : [{ ...shape, ...op.fields } as BoardShape]
      })
    }
    default:
      return []
  }
}

/** The ids a standing erase will take — the canvas dims them. */
export const erasingOf = (gesture: Gesture): ReadonlySet<string> =>
  new Set(gesture.kind === "erase" ? gesture.ids : [])

export { isBoxKind, isLineKind }
