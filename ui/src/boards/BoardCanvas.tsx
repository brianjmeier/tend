/**
 * The Board: a conversation's boards, drawn — and drawn on.
 *
 * (Not Home — `board-*` in this tree is the app's main canvas of context
 * regions, the workspace. This is the drawing board a conversation and its
 * person share, held on the session's `conversation.boards`.)
 *
 * One SVG paints the geometry the store holds and nothing it does not: a
 * rect is a rect, an arrow is an arrow, the text is what the author typed,
 * a colour is the name the author chose. The canvas has no notion of note,
 * step, or worker. It reads the store, it dispatches `board.patch`, and
 * the snapshot answers — the same loop every other surface here runs.
 * Excalidraw is the reference for the hand: its tools, its keys, its wheel.
 *
 * The pen (`pen.ts`) is pure: this file maps pointer events into board
 * coordinates, hands them to the pen, paints the preview it describes, and
 * sends the ONE patch a finished gesture is worth. What the hand just sent
 * is painted at once from the ops (`apply-ops.ts`) until the snapshot
 * carries it back — or the daemon refuses, and the sheet drops it and
 * prints the sentence. Text is typed into an HTML editor laid over the
 * shape in screen space and committed as one `set`/`add`.
 *
 * The camera — pan, zoom, the fit — is the canvas's own and never rides
 * the wire. A fit happens once, when a board that already has shapes is
 * first shown, and again only when the hand asks (the zoom pill, ⇧1).
 *
 * The one crossing: a shape carrying `link.session` is a CARD — inside a
 * box: the author's title, the session's name, its state dot and word, the
 * agent's hand line, as much as the box has room for; beneath a shape with
 * no interior: the name and the word. The same words the session card on
 * Home prints, resolved live from the snapshot; a press on the card opens
 * the session on the stage. A link whose session has left the snapshot
 * prints the last name seen for it, greyed, and `gone` — the link stands
 * until a hand unlinks it. The link is made from the selection's island.
 *
 * The second hand is visible: the store's `selection` says who set it
 * (`selectedBy`), and a selection the agent made wears its own dashed
 * outline and hand-voice label rather than the accent the person's wears.
 *
 * Print voice throughout: thin firm strokes over the sheet's own dot grid,
 * mono facts, the hand only where the agent speaks. An empty board is
 * empty. Everything here is utilities over the design system's tokens —
 * there is no stylesheet behind this file.
 */

import {
  Archive,
  ArrowUpRight,
  Circle,
  Diamond,
  Eraser,
  Hand,
  Maximize,
  Minus,
  MousePointer2,
  Pencil,
  PencilSparkles,
  Plus,
  Redo2,
  Square,
  Type,
  Undo2,
} from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"

import { useTabCarry } from "./use-tab-carry"

import {
  BOARD_PATH_WIDTH_DEFAULT,
  BOARD_PATH_WIDTH_MAX,
  isLineKind,
  renderedArrowRoute,
  type BoardAnchor,
  type BoardColor,
  type BoardPoint,
  type BoardRecord,
  type BoardShape,
  type BoardTextSize,
  routeMidpoint,
} from "../../../src/board-geometry"
import {
  BOARD_TEXT_LINE_OF,
  BOARD_TEXT_SIZE_PX,
  boxTextLines,
  textShapeLines,
} from "../../../src/board-text"
import type { BoardOp } from "../../../src/tend/index"
import type {
  BoardAddress,
  TendBoardContext,
  TendBoardSession,
  TendBoardViewerFace,
  TendBoardViewerIdentity,
  TendClientPort,
} from "../client"
import { applyOpsLocally } from "./apply-ops"
import { BoardViewerChips } from "./BoardHands"
import { useBoardPresence, type PresenceTimers } from "./presence"
import { type BoardCompanion } from "../screen"
import { fitLine, glanceOf, sessionStateWord, type Glance } from "./glance"
import { LinkPicker } from "./LinkPicker"
import {
  dropRefused,
  EMPTY_HISTORY,
  record,
  takeRedo,
  takeUndo,
  type History,
  type HistoryEntry,
} from "./history"
import {
  cornersOf,
  duplicateOps,
  erasingOf,
  extentOf,
  IDLE,
  isBox,
  newShapeId,
  normalizeBox,
  nudgeOps,
  hitShape,
  penDown,
  penMove,
  penUp,
  previewOf,
  TOOL_KEYS,
  TOOLS,
  waypointArrowOf,
  type Corner,
  type Ends,
  type Gesture,
  type PenWorld,
  type Tool,
} from "./pen"

/** Zoom bounds, Excalidraw's. */
export const ZOOM_MIN = 0.1
export const ZOOM_MAX = 10
/** ⌘-wheel: this much per 100px of wheel — four notches double it. */
export const ZOOM_PER_100PX = 1.2
/** The room a fit leaves around the drawing, in screen pixels. */
const FIT_MARGIN_PX = 40
/** A fit never magnifies: a small drawing stays at 1:1 rather than
 *  ballooning to fill the stage. */
const FIT_ZOOM_MAX = 1
/** What a fit assumes when the canvas has no measured size yet (a test, a
 *  first paint before layout). */
const FALLBACK_VIEWPORT = { width: 800, height: 600 }
/** A resize handle's half-size on screen, whatever the zoom. */
const HANDLE_PX = 4
/** A press that travels less than this on screen is a click, not a pan. */
const CLICK_SLOP_PX = 3
/** The room the island keeps from the sheet's edge, and from the selection. */
const ISLAND_MARGIN_PX = 8
/* The tools that put something on the sheet. */
const DRAWING_TOOLS: ReadonlySet<Tool> = new Set<Tool>(["rect", "diamond", "ellipse", "arrow", "line", "path", "smart", "text"])
/** Under this sheet width the island wraps to more than one row. */
const ISLAND_WRAP_BELOW_PX = 400
/** The room a foot palette (44px presses, its own margins) takes at the sheet's bottom. */
const ISLAND_PALETTE_RESERVE_PX = 72
/** What the island measures before it has been measured. */
const ISLAND_GUESS = { width: 320, height: 34 }

/** Text: the sizes a text shape may wear, in board px; the line height
 *  follows the smallest one's 12/14. Absent is `s` — today's 12px. Both
 *  are the board's own, shared with the image so the same words land in
 *  the same places on the canvas and in `board.read({ as: "image" })`. */
export const TEXT_SIZE_PX: Record<BoardTextSize, number> = BOARD_TEXT_SIZE_PX
const LINE_OF = BOARD_TEXT_LINE_OF
const LABEL_LINE_PX = LINE_OF(TEXT_SIZE_PX.s)
/** A text shape's extent, unmeasured: enough room for a line to fit. */
const TEXT_EXTENT = { w: 120, h: LABEL_LINE_PX }

/** The colours a shape may wear — names, resolved per appearance by the
 *  tokens. The palette's current one is what the next shape takes. */
export const BOARD_COLORS: readonly BoardColor[] = ["ink", "accent", "green", "amber", "brick", "muted"]
const STROKE_OF: Record<BoardColor, string> = {
  ink: "stroke-ink",
  accent: "stroke-accent",
  green: "stroke-green",
  amber: "stroke-warning-text",
  brick: "stroke-brick",
  muted: "stroke-muted",
}
const FILL_OF: Record<BoardColor, string> = {
  ink: "fill-ink",
  accent: "fill-accent",
  green: "fill-green",
  amber: "fill-warning-text",
  brick: "fill-brick",
  muted: "fill-muted",
}
const BG_OF: Record<BoardColor, string> = {
  ink: "bg-ink",
  accent: "bg-accent",
  green: "bg-green",
  amber: "bg-warning-text",
  brick: "bg-brick",
  muted: "bg-muted",
}
const VAR_OF: Record<BoardColor, string> = {
  ink: "var(--color-ink)",
  accent: "var(--color-accent)",
  green: "var(--color-green)",
  amber: "var(--color-warning-text)",
  brick: "var(--color-brick)",
  muted: "var(--color-muted)",
}
const colorOf = (shape: BoardShape): BoardColor => shape.color ?? "ink"

type Camera = { readonly x: number; readonly y: number; readonly scale: number }

/** A fresh board id, client-side: short, unique enough for one session's
 *  handful of boards, and speakable in the strip until it is named. */
export const newBoardId = (): string =>
  `b-${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`

/** The one op that starts a board: patching an unknown id creates it, and
 *  `clear` on a fresh board is the empty stroke. No name — the strip
 *  shows the id until the tab is renamed. */
export const startBoard = (
  client: TendClientPort,
  address: BoardAddress | string,
): { id: string; done: Promise<void> } => {
  const id = newBoardId()
  return {
    id,
    done: client.patchBoard({ ...selectorOf(address), board: id, ops: [{ op: "clear" }] }),
  }
}

/** The owner field `board.patch` takes for an address — a bare id is a
 *  session's, the way every caller before the desk spoke. */
export const selectorOf = (
  address: BoardAddress | string,
): { session: string } | { context: string } =>
  typeof address === "string"
    ? { session: address }
    : "session" in address
      ? { session: address.session }
      : { context: address.context }

/** A board asked for by id before its first stroke: empty, revision 0, so
 *  the sheet draws and the first patch creates it. */
const EMPTY_BOARD: BoardRecord = { revision: 0, shapes: [] }

/* The state word lives with the glance now; the canvas still exports it. */
export { sessionStateWord }

/** The glance's dot radius and the gap to its text, in board units. */
const GLANCE_DOT_R = 3
const GLANCE_GAP = 5
/** The room a card keeps from a box's stroke on each side. */
const GLANCE_INSET = 8

/* ————— geometry ————— */

type Box = { x: number; y: number; w: number; h: number }
type Place = { center: BoardPoint; box?: Box; kind?: "rect" | "ellipse" | "diamond" }

const centroid = (points: readonly BoardPoint[]): BoardPoint => {
  if (points.length === 0) return { x: 0, y: 0 }
  let x = 0
  let y = 0
  for (const point of points) {
    x += point.x
    y += point.y
  }
  return { x: x / points.length, y: y / points.length }
}

/** Where a shape is, for a line that names it: its center, and its box
 *  when it has one — the line stops at the box's edge, not its middle. */
const placeOf = (shape: BoardShape, byId: ReadonlyMap<string, BoardShape>): Place | undefined => {
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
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
      /* A line at a line: its midpoint, one hop only — a line naming
         itself or a chain resolves to nothing rather than looping. */
      const from = pointOf(shape.from, byId, shape.id)
      const to = pointOf(shape.to, byId, shape.id)
      if (from === undefined || to === undefined) return undefined
      const route = renderedArrowRoute(shape, from, to)
      return { center: routeMidpoint(route) }
    }
  }
}

const pointOf = (
  anchor: BoardAnchor,
  byId: ReadonlyMap<string, BoardShape>,
  self?: string,
): BoardPoint | undefined => {
  if (typeof anchor !== "string") return anchor
  if (anchor === self) return undefined
  const shape = byId.get(anchor)
  return shape === undefined ? undefined : placeOf(shape, byId)?.center
}

/** The point on a box's edge where the segment from its center toward
 *  `toward` leaves it: the rect's side, the ellipse's rim, the diamond's
 *  facet. */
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

/** A line's two ends on the canvas, or nothing when an end names a shape
 *  the board no longer holds — the store allows the dangle; the drawing
 *  simply has no line to show for it. */
export const arrowEnds = (
  shape: Extract<BoardShape, { kind: "arrow" | "line" }>,
  byId: ReadonlyMap<string, BoardShape>,
): Ends | undefined => {
  const resolve = (anchor: BoardAnchor): Place | undefined =>
    typeof anchor === "string"
      ? (() => {
          if (anchor === shape.id) return undefined
          const target = byId.get(anchor)
          return target === undefined ? undefined : placeOf(target, byId)
        })()
      : { center: anchor }
  const from = resolve(shape.from)
  const to = resolve(shape.to)
  if (from === undefined || to === undefined) return undefined
  const route = shape.kind === "arrow" ? (shape.points ?? []) : []
  return {
    from: edgeToward(from, route[0] ?? to.center),
    to: edgeToward(to, route.at(-1) ?? from.center),
  }
}

/** The painted route, including clipped anchors and any curved-arrow
 *  waypoints. Straight arrows and lines remain exactly two points. */
export const arrowRoute = (
  shape: Extract<BoardShape, { kind: "arrow" | "line" }>,
  byId: ReadonlyMap<string, BoardShape>,
): BoardPoint[] | undefined => {
  const ends = arrowEnds(shape, byId)
  if (ends === undefined) return undefined
  return renderedArrowRoute(shape, ends.from, ends.to)
}

/** The drawing's extent: every shape's box, lines by their resolved ends,
 *  paths by their points, text by a nominal line. Nothing = undefined. */
export const boundsOf = (shapes: readonly BoardShape[]): Box | undefined => {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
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
  for (const shape of shapes) {
    switch (shape.kind) {
      case "rect":
      case "ellipse":
      case "diamond":
        take(shape.x, shape.y)
        take(shape.x + shape.w, shape.y + shape.h)
        break
      case "text":
        take(shape.x, shape.y - TEXT_EXTENT.h / 2)
        take(shape.x + TEXT_EXTENT.w, shape.y + TEXT_EXTENT.h / 2)
        break
      case "path":
        for (const point of shape.points) take(point.x, point.y)
        break
      case "arrow":
      case "line": {
        const route = arrowRoute(shape, byId)
        if (route === undefined) break
        for (const point of route) take(point.x, point.y)
        break
      }
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return undefined
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) }
}

/** The camera that shows the whole drawing with a margin, centered, zoom
 *  clamped to [ZOOM_MIN, FIT_ZOOM_MAX]. An empty drawing is the origin at 1:1. */
export const fitCamera = (
  shapes: readonly BoardShape[],
  viewport: { width: number; height: number },
): Camera => {
  const box = boundsOf(shapes)
  if (box === undefined) return { x: 0, y: 0, scale: 1 }
  const room = {
    width: Math.max(1, viewport.width - FIT_MARGIN_PX * 2),
    height: Math.max(1, viewport.height - FIT_MARGIN_PX * 2),
  }
  const fit = Math.min(
    box.w > 0 ? room.width / box.w : FIT_ZOOM_MAX,
    box.h > 0 ? room.height / box.h : FIT_ZOOM_MAX,
  )
  const scale = Math.min(FIT_ZOOM_MAX, Math.max(ZOOM_MIN, fit))
  return {
    scale,
    x: (viewport.width - box.w * scale) / 2 - box.x * scale,
    y: (viewport.height - box.h * scale) / 2 - box.y * scale,
  }
}

/** The camera at 1:1 with the drawing centered — the zoom pill's second
 *  press, ⇧0. An empty drawing is the origin. */
export const actualCamera = (
  shapes: readonly BoardShape[],
  viewport: { width: number; height: number },
): Camera => {
  const box = boundsOf(shapes)
  if (box === undefined) return { x: 0, y: 0, scale: 1 }
  return {
    scale: 1,
    x: (viewport.width - box.w) / 2 - box.x,
    y: (viewport.height - box.h) / 2 - box.y,
  }
}

/** The camera after a wheel: ⌘/ctrl (and a trackpad's pinch, which arrives
 *  the same way) zooms about the cursor; a plain wheel or two fingers pan. */
export const wheelCamera = (
  camera: Camera,
  wheel: { deltaX: number; deltaY: number; zoom: boolean; at: { x: number; y: number } },
): Camera => {
  if (!wheel.zoom) return { ...camera, x: camera.x - wheel.deltaX, y: camera.y - wheel.deltaY }
  const scale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, camera.scale * Math.pow(ZOOM_PER_100PX, -wheel.deltaY / 100)))
  const ratio = scale / camera.scale
  return {
    scale,
    x: wheel.at.x - (wheel.at.x - camera.x) * ratio,
    y: wheel.at.y - (wheel.at.y - camera.y) * ratio,
  }
}

export { companionOf, type BoardCompanion } from "../screen"

/** What the phone's palette keeps: view-and-annotate. */
export const PHONE_TOOLS: readonly Tool[] = ["select", "smart", "path"]

/** The pressures a stroke pressed so far, as a running sum — the width is
 *  wanted once, at the pen's lift, and the preview reads it off two numbers
 *  rather than the whole stroke on every sample. */
type PressureSum = { sum: number; count: number }

const NO_PRESSURE: PressureSum = { sum: 0, count: 0 }

const pressed = (held: PressureSum, pressure: number): PressureSum =>
  Number.isFinite(pressure) && pressure > 0
    ? { sum: held.sum + pressure, count: held.count + 1 }
    : held

/** A pen's weight for one path: the mean of the pressures it pressed,
 *  0.5 (a mouse, a pen that reports none) being today's stroke. Nothing
 *  when the stroke would only restate the default. */
export const pathWidthOfSum = ({ sum, count }: PressureSum): number | undefined => {
  if (count === 0) return undefined
  const mean = sum / count
  const width = Math.round(Math.min(BOARD_PATH_WIDTH_MAX, Math.max(0.5, mean * 2 * BOARD_PATH_WIDTH_DEFAULT)) * 100) / 100
  return width === BOARD_PATH_WIDTH_DEFAULT ? undefined : width
}

export const pathWidthOf = (pressures: readonly number[]): number | undefined =>
  pathWidthOfSum(pressures.reduce(pressed, NO_PRESSURE))

/** What a pointer pressed, as the browser tells it — 0.5 when it says
 *  nothing, the way a mouse presses. */
const pressureOf = (event: { pressure?: number }): number =>
  typeof event.pressure === "number" && Number.isFinite(event.pressure) ? event.pressure : 0.5

/** Two fingers: the camera that keeps the board point under the first
 *  midpoint under the current one, scaled by how far the fingers moved
 *  apart — Excalidraw's pinch. `from` is the pair as it stood when the
 *  pinch began, with the camera of that moment. */
export const pinchCamera = (
  from: { readonly camera: Camera; readonly a: { x: number; y: number }; readonly b: { x: number; y: number } },
  a: { x: number; y: number },
  b: { x: number; y: number },
): Camera => {
  const d0 = Math.hypot(from.b.x - from.a.x, from.b.y - from.a.y)
  const d = Math.hypot(b.x - a.x, b.y - a.y)
  const scale = d0 === 0 ? from.camera.scale : Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, (from.camera.scale * d) / d0))
  const mid0 = { x: (from.a.x + from.b.x) / 2, y: (from.a.y + from.b.y) / 2 }
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const under = { x: (mid0.x - from.camera.x) / from.camera.scale, y: (mid0.y - from.camera.y) / from.camera.scale }
  return { scale, x: mid.x - under.x * scale, y: mid.y - under.y * scale }
}

/** Where a shape's text sits, for the editor to lay over it. */
const textAnchorOf = (shape: BoardShape, byId: ReadonlyMap<string, BoardShape>): { at: BoardPoint; box?: Box } | undefined => {
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
      return { at: { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 }, box: { x: shape.x, y: shape.y, w: shape.w, h: shape.h } }
    case "text":
      return { at: { x: shape.x, y: shape.y } }
    case "arrow":
    case "line": {
      const route = arrowRoute(shape, byId)
      if (route === undefined) return undefined
      return { at: routeMidpoint(route) }
    }
    case "path":
      return undefined
  }
}

/* ————— the drawing ————— */

/** Text at a size and weight: `size` and `bold` are the shape's own; a
 *  box's label and an arrow's ride at the smallest. */
const Label = ({
  x,
  y,
  lines,
  anchor = "middle",
  fill,
  px = TEXT_SIZE_PX.s,
  bold = false,
  halo = false,
}: {
  readonly x: number
  readonly y: number
  readonly lines: readonly string[]
  readonly anchor?: "start" | "middle"
  readonly fill: string
  readonly px?: number
  readonly bold?: boolean
  /** An arrow's label wears the sheet's paper behind it. */
  readonly halo?: boolean
}) => {
  if (lines.length === 0) return null
  const line = LINE_OF(px)
  const start = y - ((lines.length - 1) * line) / 2
  return (
    <text
      x={x}
      y={start}
      textAnchor={anchor}
      dominantBaseline="middle"
      data-label=""
      className={`${fill} font-sans pointer-events-none${bold ? " font-semibold" : ""}${
        halo ? " [paint-order:stroke] stroke-board-paper stroke-[4]" : " stroke-none"
      }`}
      style={{ fontSize: px }}
    >
      {lines.map((held, index) => (
        <tspan key={index} x={x} dy={index === 0 ? 0 : line}>
          {held}
        </tspan>
      ))}
    </text>
  )
}

const DOT_OF: Record<Glance["tone"], string> = {
  running: "fill-positive-dot stroke-positive-dot",
  "needs-you": "fill-warning-dot stroke-warning-dot",
  settled: "fill-paper stroke-hairline",
  resting: "fill-paper stroke-hairline",
  gone: "fill-paper stroke-muted opacity-55",
}
const GLANCE_TEXT = "fill-muted font-mono stroke-none"

/** The glance beneath a shape with no interior: a dot in the session's
 *  tone and one mono line, a press on which opens the session. */
const GlanceMark = ({
  shapeId,
  glance,
  text,
  x,
  y,
  anchor,
  onOpen,
}: {
  readonly shapeId: string
  readonly glance: Glance
  readonly text: string
  readonly x: number
  readonly y: number
  readonly anchor: "start" | "middle"
  readonly onOpen?: () => void
}) => {
  const textWidth = text.length * 6.3
  const total = GLANCE_DOT_R * 2 + GLANCE_GAP + textWidth
  const left = anchor === "middle" ? x - total / 2 : x
  return (
    <g
      data-glance={shapeId}
      data-tone={glance.tone}
      className={`cursor-pointer [&:hover_text]:fill-ink [&:hover_text]:underline${glance.gone ? " [&_text]:opacity-55" : ""}`}
      role="link"
      aria-label={`Open ${glance.name}`}
      onClick={onOpen}
    >
      <title>{`Open ${glance.name}`}</title>
      <rect className="fill-transparent stroke-none" x={left - 2} y={y - LABEL_LINE_PX / 2} width={total + 4} height={LABEL_LINE_PX} />
      <circle className={`${DOT_OF[glance.tone]} stroke-[1.25]`} cx={left + GLANCE_DOT_R} cy={y} r={GLANCE_DOT_R} />
      <text x={left + GLANCE_DOT_R * 2 + GLANCE_GAP} y={y} textAnchor="start" dominantBaseline="middle" className={GLANCE_TEXT} style={{ fontSize: 10.5 }}>
        {text}
      </text>
    </g>
  )
}

/** The card inside a linked box: the session card's grammar on the sheet.
 *  As many lines as the box has room for — title, name, dot + word, the
 *  agent's hand line — centred; the whole box is the door. */
const CARD_TITLE_PX = 13
const CARD_LINE_PX = 11.5
const CARD_HAND_PX = 17
const CARD_GAP = 5
const cardLines = (
  title: readonly string[],
  glance: Glance,
  box: Box,
): readonly { kind: "title" | "name" | "state" | "hand"; text: string; px: number }[] => {
  const room = box.w - GLANCE_INSET * 2
  const cut = (text: string, px: number) => fitLine(text, Math.max(0, (room * 6.3) / (px * 0.6)))
  const lines: { kind: "title" | "name" | "state" | "hand"; text: string; px: number }[] = []
  const full = box.w >= 120 && box.h >= 70
  const some = box.w >= 80 && box.h >= 40
  if (!some) return [{ kind: "state", text: "", px: CARD_LINE_PX }]
  for (const line of title) lines.push({ kind: "title", text: cut(line, CARD_TITLE_PX), px: CARD_TITLE_PX })
  /* The name rides a full card; a small one without a title of its own
     prints the name where the title would be, so the door says where. */
  if (full || title.length === 0) lines.push({ kind: "name", text: cut(glance.name, CARD_LINE_PX), px: CARD_LINE_PX })
  lines.push({ kind: "state", text: cut(glance.word, CARD_LINE_PX), px: CARD_LINE_PX })
  if (full && glance.hand !== undefined) lines.push({ kind: "hand", text: cut(glance.hand, CARD_HAND_PX), px: CARD_HAND_PX })
  return lines
}

const LinkedCard = ({
  shape,
  glance,
  fill,
  onOpen,
}: {
  readonly shape: Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>
  readonly glance: Glance
  readonly fill: string
  readonly onOpen?: () => void
}) => {
  const cx = shape.x + shape.w / 2
  const cy = shape.y + shape.h / 2
  const title = shape.text === undefined || shape.text.length === 0 ? [] : shape.text.split("\n")
  const lines = cardLines(title, glance, { x: shape.x, y: shape.y, w: shape.w, h: shape.h })
  const heights = lines.map((line) => LINE_OF(line.px))
  const total = heights.reduce((sum, height) => sum + height, 0) + CARD_GAP * Math.max(0, lines.length - 1)
  let y = cy - total / 2
  return (
    <g
      data-glance={shape.id}
      data-tone={glance.tone}
      className={`cursor-pointer [&:hover_text]:fill-ink${glance.gone ? " opacity-55" : ""}`}
      role="link"
      aria-label={`Open ${glance.name}`}
      onClick={onOpen}
    >
      <title>{`Open ${glance.name}`}</title>
      <rect className="fill-transparent stroke-none" x={shape.x} y={shape.y} width={shape.w} height={shape.h} />
      {lines.map((line, index) => {
        const height = heights[index]!
        const mid = y + height / 2
        y += height + CARD_GAP
        if (line.kind === "state") {
          const width = GLANCE_DOT_R * 2 + GLANCE_GAP + line.text.length * 6.3
          const left = cx - width / 2
          return (
            <g key={index} data-card={line.kind}>
              <circle className={`${DOT_OF[glance.tone]} stroke-[1.25]`} cx={left + GLANCE_DOT_R} cy={mid} r={GLANCE_DOT_R} />
              {line.text.length === 0 ? null : (
                <text x={left + GLANCE_DOT_R * 2 + GLANCE_GAP} y={mid} dominantBaseline="middle" className={GLANCE_TEXT} style={{ fontSize: line.px }}>
                  {line.text}
                </text>
              )}
            </g>
          )
        }
        const className =
          line.kind === "title"
            ? `${fill} font-sans font-semibold stroke-none`
            : line.kind === "hand"
              ? "fill-muted font-hand stroke-none"
              : GLANCE_TEXT
        return (
          <text key={index} data-card={line.kind} x={cx} y={mid} textAnchor="middle" dominantBaseline="middle" className={className} style={{ fontSize: line.px }}>
            {line.text}
          </text>
        )
      })}
    </g>
  )
}

/** The outline a selected shape without an interior wears: its extent,
 *  4 screen px out, rounded — the wash a box gets, drawn as a ring. */
const SelectionRing = ({ box, pad, presence }: { readonly box: Box; readonly pad: number; readonly presence: boolean }) => (
  <rect
    data-ring=""
    className={presence ? "fill-none stroke-positive-dot stroke-1" : "fill-none stroke-accent-line stroke-1"}
    x={box.x - pad}
    y={box.y - pad}
    width={box.w + pad * 2}
    height={box.h + pad * 2}
    rx={pad}
    {...(presence ? { strokeDasharray: "3 3" } : {})}
  />
)

const Shape = ({
  shape,
  byId,
  selected,
  presence = false,
  glance,
  onOpen,
  preview = false,
  erasing = false,
  scale = 1,
  pointer = "cursor-pointer",
}: {
  readonly shape: BoardShape
  readonly byId: ReadonlyMap<string, BoardShape>
  readonly selected: boolean
  /** The selection is the agent's: the outline is its, not the accent. */
  readonly presence?: boolean
  /** The linked session's glance, resolved by the canvas. */
  readonly glance?: Glance
  /** Opens the linked session on the stage. */
  readonly onOpen?: () => void
  /** A gesture's own drawing: painted, never pressed. */
  readonly preview?: boolean
  /** Under the eraser: dimmed until the up takes it. */
  readonly erasing?: boolean
  /** The camera's zoom — for rings and pads that keep their screen size. */
  readonly scale?: number
  /** The cursor the tool gives a shape. */
  readonly pointer?: string
}) => {
  const color = colorOf(shape)
  const stroke = selected && !presence ? "stroke-accent" : STROKE_OF[color]
  const width = selected && !presence ? "stroke-[1.75]" : "stroke-[1.25]"
  const fill = FILL_OF[color]
  const wash = selected ? (presence ? "fill-none" : "fill-selection") : "fill-none"
  const common = {
    ...(preview ? { "data-preview": shape.kind } : { "data-shape": shape.id }),
    "data-kind": shape.kind,
    "data-color": color,
    ...(selected ? { "data-selected": presence ? "agent" : "true" } : {}),
    className: `${stroke} ${width} fill-none ${preview ? "pointer-events-none" : pointer}${erasing ? " opacity-35" : ""}${
      shape.kind === "path" ? " [pointer-events:stroke]" : ""
    }`,
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
    ...(preview ? { strokeDasharray: "4 3" } : {}),
  }
  const pad = 4 / scale
  const ring = selected && shape.kind !== "rect" && shape.kind !== "ellipse" && shape.kind !== "diamond"
  const extent = ring ? boundsOf([shape]) : undefined
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond": {
      const cx = shape.x + shape.w / 2
      const cy = shape.y + shape.h / 2
      const label = boxTextLines(shape)
      return (
        <g {...common}>
          {shape.kind === "rect" ? (
            <rect className={wash} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={3} />
          ) : shape.kind === "ellipse" ? (
            <ellipse className={wash} cx={cx} cy={cy} rx={shape.w / 2} ry={shape.h / 2} />
          ) : (
            <polygon
              className={wash}
              points={`${cx},${shape.y} ${shape.x + shape.w},${cy} ${cx},${shape.y + shape.h} ${shape.x},${cy}`}
            />
          )}
          {selected && presence ? <SelectionRing box={{ x: shape.x, y: shape.y, w: shape.w, h: shape.h }} pad={pad} presence /> : null}
          {glance === undefined ? (
            <Label x={cx} y={cy} lines={label} fill={fill} />
          ) : (
            <LinkedCard shape={shape} glance={glance} fill={fill} {...(onOpen === undefined ? {} : { onOpen })} />
          )}
        </g>
      )
    }
    case "text": {
      const lines = textShapeLines(shape)
      return (
        <g {...common}>
          {extent === undefined ? null : <SelectionRing box={extent} pad={pad} presence={presence} />}
          <Label
            x={shape.x}
            y={shape.y}
            lines={lines}
            anchor="start"
            fill={fill}
            px={TEXT_SIZE_PX[shape.size ?? "s"]}
            bold={shape.bold === true}
          />
          {glance === undefined ? null : (
            <GlanceMark
              shapeId={shape.id}
              glance={glance}
              text={glance.beneath}
              x={shape.x}
              y={shape.y + (lines.length + 1) * LINE_OF(TEXT_SIZE_PX[shape.size ?? "s"]) - LABEL_LINE_PX / 2}
              anchor="start"
              {...(onOpen === undefined ? {} : { onOpen })}
            />
          )}
        </g>
      )
    }
    case "arrow":
    case "line": {
      const route = arrowRoute(shape, byId)
      if (route === undefined) return null
      const from = route[0]!
      const to = route[route.length - 1]!
      const mid = routeMidpoint(route)
      const head = selected && !presence ? "accent" : preview ? "ink" : color
      return (
        <g {...common}>
          {extent === undefined ? null : <SelectionRing box={extent} pad={pad} presence={presence} />}
          {route.length > 2 ? (
            <polyline
              className="fill-none"
              points={route.map((point) => `${point.x},${point.y}`).join(" ")}
              markerEnd={`url(#board-arrowhead-${head})`}
            />
          ) : (
            <line
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              {...(shape.kind === "arrow" ? { markerEnd: `url(#board-arrowhead-${head})` } : {})}
            />
          )}
          <Label x={mid.x} y={mid.y - LABEL_LINE_PX / 2} lines={shape.text === undefined ? [] : [shape.text]} fill={fill} halo />
          {glance === undefined ? null : (
            <GlanceMark
              shapeId={shape.id}
              glance={glance}
              text={glance.beneath}
              x={mid.x}
              y={mid.y + LABEL_LINE_PX / 2}
              anchor="middle"
              {...(onOpen === undefined ? {} : { onOpen })}
            />
          )}
        </g>
      )
    }
    case "path": {
      const at = centroid(shape.points)
      return (
        <g {...common}>
          {extent === undefined ? null : <SelectionRing box={extent} pad={pad} presence={presence} />}
          <polyline
            className="fill-none"
            points={shape.points.map((point) => `${point.x},${point.y}`).join(" ")}
            {...(shape.width === undefined ? {} : { style: { strokeWidth: shape.width } })}
          />
          {glance === undefined ? null : (
            <GlanceMark
              shapeId={shape.id}
              glance={glance}
              text={glance.beneath}
              x={at.x}
              y={at.y + LABEL_LINE_PX}
              anchor="middle"
              {...(onOpen === undefined ? {} : { onOpen })}
            />
          )}
        </g>
      )
    }
  }
}

/* ————— the chrome ————— */

const QUIET_PRESS =
  "inline-grid shrink-0 cursor-pointer place-items-center rounded-control border-0 bg-transparent p-0 text-muted transition-colors hover:bg-accent-wash hover:text-accent"

/** The strip's compact control for adding another board. The app-bar pen
 *  opens the workspace itself; creation stays inside it. */
export const AddBoardButton = ({ onPress }: { readonly onPress: () => void }) => (
  <button
    type="button"
    className={`${QUIET_PRESS} size-[26px]`}
    aria-label="Add a board"
    title="Add a board"
    onClick={onPress}
  >
    <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
  </button>
)

/** The tools: one icon per tool, its letter in the corner, the pressed one
 *  in the accent. Names and keys ride the tooltip and the accessible label
 *  — data, not a sentence. */
const TOOL_FACES: Record<Tool, { readonly label: string; readonly Icon: typeof Square }> = {
  select: { label: "Select", Icon: MousePointer2 },
  hand: { label: "Hand", Icon: Hand },
  rect: { label: "Rectangle", Icon: Square },
  diamond: { label: "Diamond", Icon: Diamond },
  ellipse: { label: "Ellipse", Icon: Circle },
  arrow: { label: "Arrow", Icon: ArrowUpRight },
  line: { label: "Line", Icon: Minus },
  path: { label: "Pencil", Icon: Pencil },
  smart: { label: "Smart draw", Icon: PencilSparkles },
  text: { label: "Text", Icon: Type },
  eraser: { label: "Eraser", Icon: Eraser },
}

export const toolTitle = (tool: Tool): string =>
  `${TOOL_FACES[tool].label} — ${TOOL_KEYS[tool].map((key) => key.toUpperCase()).join(" / ")}`

const PALETTE_PRESS =
  "relative inline-grid size-[33px] shrink-0 cursor-pointer place-items-center rounded-control border-0 bg-transparent p-0 text-muted transition-colors hover:text-accent aria-pressed:bg-accent-wash aria-pressed:text-accent disabled:cursor-default disabled:opacity-[.42] disabled:hover:text-muted"
/** The same press at a finger's size — the tablet's and the phone's. */
const PALETTE_PRESS_TOUCH = PALETTE_PRESS.replace("size-[33px]", "size-11")
const KEY_HINT = "pointer-events-none absolute bottom-[2px] right-[3px] font-mono text-[8px] leading-none text-muted"
const FLOAT =
  "z-[2] border border-hairline bg-[color-mix(in_srgb,var(--color-surface)_92%,transparent)] shadow-float"

/** A colour, as a disc: 10px of the colour, a 1px gap of paper, a 2px
 *  ring of the colour — 16px in all, the tool glyphs' visual size. */
const Swatch = ({
  color,
  current,
  size = 16,
  label,
  onPick,
}: {
  readonly color: BoardColor
  readonly current: boolean
  readonly size?: number
  readonly label: string
  readonly onPick: () => void
}) => {
  const ring = 2
  const gap = 1
  const disc = size - (ring + gap) * 2
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={current}
      data-color={color}
      className="inline-grid shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0"
      style={{ width: size, height: size }}
      onClick={onPick}
    >
      <span
        aria-hidden="true"
        className={`block rounded-full ${BG_OF[color]}`}
        style={{
          width: disc,
          height: disc,
          boxShadow: current
            ? `0 0 0 ${gap}px var(--color-board-paper), 0 0 0 ${gap + ring}px ${VAR_OF[color]}`
            : `0 0 0 ${gap}px var(--color-board-paper), 0 0 0 ${gap + ring}px color-mix(in srgb, ${VAR_OF[color]} 35%, transparent)`,
        }}
      />
    </button>
  )
}

const Swatches = ({
  current,
  size = 12,
  onPick,
}: {
  readonly current: BoardColor | undefined
  readonly size?: number
  readonly onPick: (color: BoardColor) => void
}) => (
  <span className="inline-flex items-center gap-2" role="group" aria-label="Colour">
    {BOARD_COLORS.map((color) => (
      <Swatch key={color} color={color} current={color === current} size={size} label={color} onPick={() => onPick(color)} />
    ))}
  </span>
)

/** The palette: the tools, the colour the next shape takes, Undo · Redo —
 *  floating at the sheet's foot, its letter under each tool. */
const Palette = ({
  tool,
  onPick,
  color,
  onColor,
  history,
  onUndo,
  onRedo,
  companion,
}: {
  readonly tool: Tool
  readonly onPick: (tool: Tool) => void
  readonly color: BoardColor
  readonly onColor: (color: BoardColor) => void
  readonly history: History
  readonly onUndo: () => void
  readonly onRedo: () => void
  readonly companion?: BoardCompanion
}) => {
  const [colorsOpen, setColorsOpen] = useState(false)
  const touch = companion !== undefined
  const press = touch ? PALETTE_PRESS_TOUCH : PALETTE_PRESS
  const tools = companion === "phone" ? PHONE_TOOLS : TOOLS
  const rail = companion === "tablet-portrait"
  return (
    <div
      className={`absolute flex gap-0.5 rounded-[9px] p-[3px] ${FLOAT} ${
        rail
          ? "left-3.5 top-1/2 -translate-y-1/2 flex-col items-center"
          : "bottom-3.5 left-1/2 -translate-x-1/2 items-center"
      }`}
      role="toolbar"
      aria-label="Tools"
      aria-orientation={rail ? "vertical" : undefined}
      data-companion={companion}
    >
      {tools.map((candidate) => {
        const { label, Icon } = TOOL_FACES[candidate]
        return (
          <button
            key={candidate}
            type="button"
            className={press}
            aria-label={label}
            title={toolTitle(candidate)}
            aria-pressed={candidate === tool}
            onClick={() => onPick(candidate)}
          >
            <Icon size={touch ? 18 : 14} strokeWidth={1.8} aria-hidden="true" />
            {touch ? null : (
              <span className={KEY_HINT} aria-hidden="true">
                {TOOL_KEYS[candidate][0]?.toUpperCase()}
              </span>
            )}
          </button>
        )
      })}
      <span className={rail ? "h-1.5 shrink-0" : "w-1.5 shrink-0"} aria-hidden="true" />
      <span className="relative inline-grid">
        <button
          type="button"
          className={press}
          aria-label={`Colour — ${color}`}
          title={`Colour — ${color} (C)`}
          aria-haspopup="true"
          aria-expanded={colorsOpen}
          data-current-color={color}
          onClick={() => setColorsOpen((open) => !open)}
        >
          <span
            aria-hidden="true"
            className={`block size-2.5 rounded-full ${BG_OF[color]}`}
            style={{ boxShadow: `0 0 0 1px var(--color-board-paper), 0 0 0 3px ${VAR_OF[color]}` }}
          />
          {touch ? null : (
            <span className={KEY_HINT} aria-hidden="true">
              C
            </span>
          )}
        </button>
        {colorsOpen ? (
          <div
            className={`absolute flex items-center rounded-control px-2.5 py-2 ${FLOAT} ${
              rail ? "left-[calc(100%+8px)] top-1/2 -translate-y-1/2" : "bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2"
            }`}
          >
            <Swatches
              current={color}
              size={touch ? 22 : 16}
              onPick={(picked) => {
                onColor(picked)
                setColorsOpen(false)
              }}
            />
          </div>
        ) : null}
      </span>
      <span className={rail ? "h-1.5 shrink-0" : "w-1.5 shrink-0"} aria-hidden="true" />
      <button
        type="button"
        className={press}
        aria-label="Undo"
        title="Undo — ⌘Z"
        disabled={history.undo.length === 0}
        onClick={onUndo}
      >
        <Undo2 size={touch ? 18 : 14} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {companion === "phone" ? null : (
        <button
          type="button"
          className={press}
          aria-label="Redo"
          title="Redo — ⌘⇧Z"
          disabled={history.redo.length === 0}
          onClick={onRedo}
        >
          <Redo2 size={touch ? 18 : 14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

const ISLAND_VERB = "cursor-pointer border-0 bg-transparent p-0 text-label font-semibold text-accent hover:text-accent-hover"
const ISLAND_BAR = "h-4 w-px shrink-0 bg-hairline"

/** What the editor is over: a shape's text, a text being placed, or a tab. */
type Editor =
  | { kind: "shape"; id: string; value: string }
  | { kind: "place"; at: BoardPoint; value: string }
  | { kind: "tab"; board: string; value: string }

/** A patch the hand sent and the snapshot has not answered: painted from
 *  its ops until the board's revision reaches the one it will carry. */
type Pending = { readonly board: string; readonly revision: number; readonly ops: readonly BoardOp[] }

const CURSOR_OF: Record<string, string> = {
  select: "cursor-default",
  hand: "cursor-grab",
  panning: "cursor-grabbing",
  rect: "cursor-crosshair",
  diamond: "cursor-crosshair",
  ellipse: "cursor-crosshair",
  arrow: "cursor-crosshair",
  line: "cursor-crosshair",
  path: "cursor-crosshair",
  smart: "cursor-crosshair",
  text: "cursor-text",
  eraser: "cursor-cell",
}

/** The first word of a name, the way a hand signs: "pi", "rank". */
const shortName = (name: string): string => name.split(/[\s—·]+/)[0] ?? name

export function BoardCanvas({
  client,
  session,
  address: addressed,
  resolveSession,
  contexts = [],
  onOpenSession,
  onDropped,
  companion,
  onCarryOut,
  tabs = true,
  initialBoardId,
  viewer,
  chips = true,
  onOwnFace,
  presenceTimers,
}: {
  readonly client: TendClientPort
  /** Told this hand's face as the daemon answered it — a bar that prints
   *  the other hands itself tells its own apart with it. */
  readonly onOwnFace?: (face: TendBoardViewerFace | undefined) => void
  /** This renderer's hand on the open board, announced to the daemon while
   *  the board is on the sheet so every other renderer's chips stay true.
   *  Absent, the canvas announces nothing. */
  readonly viewer?: TendBoardViewerIdentity
  /** Whether the other hands wear chips over the sheet's corner; a screen
   *  whose bar prints them itself passes false. */
  readonly chips?: boolean
  /** Test seam: the heartbeat's timers. */
  readonly presenceTimers?: PresenceTimers
  /** The board to open on, when the caller named one (a phone route, a
   *  detached window); the first board otherwise. */
  readonly initialBoardId?: string
  /** A board tab let go past the window's edge: the drawing carried out
   *  into a window of its own at that screen point. Absent where the shell
   *  has no windows to give (a browser tab, a detached window) — then a tab
   *  is only ever pressed. */
  readonly onCarryOut?: (
    screen: { readonly x: number; readonly y: number },
    boardId: string,
  ) => void
  /** The strip of the session's boards above the sheet; a window that
   *  draws its own strip turns this one off. */
  readonly tabs?: boolean
  /** The staged conversation; its `conversation.boards` is the drawing.
   *  Absent when the canvas is addressed to a context's board instead. */
  readonly session?: TendBoardSession
  /** Whose boards these are when not the session's: a context's own
   *  (`{ context }`, read from `contexts`), or a session named by id. Absent
   *  is the session prop's. */
  readonly address?: BoardAddress
  /** A linked shape's session, live from the snapshot — undefined when it
   *  has left the board. */
  readonly resolveSession?: (id: string) => TendBoardSession | undefined
  /** The snapshot's contexts: what the link picker offers, and where the
   *  canvas learns the names it prints for sessions that later leave. */
  readonly contexts?: readonly TendBoardContext[]
  /** Opens a session on the stage — a press on a linked shape's card. */
  readonly onOpenSession?: (id: string) => void
  /** Test seam: a board was dropped by the hand. */
  readonly onDropped?: (board: string) => void
  /** The whiteboard on a tablet or a phone: a touch palette, a pinch. */
  readonly companion?: BoardCompanion
}) {
  /* The holder: a conversation's boards, or a context's. Both read from the
     same snapshot; the patch carries the matching owner. */
  const address: BoardAddress =
    addressed ?? (session === undefined ? { session: "" } : { session: session.id })
  const selector = selectorOf(address)
  const holder =
    "session" in address ? session?.conversation : contexts.find((candidate) => candidate.id === address.context)
  const boards: Readonly<Record<string, BoardRecord>> = holder?.boards ?? {}
  /* A board the caller asked for by id that is not drawn yet (a desk's own
     `pr:3075`) stands in the strip and on the sheet, empty, until the first
     stroke creates it. */
  const wanted = initialBoardId !== undefined && boards[initialBoardId] === undefined ? initialBoardId : undefined
  const ids = wanted === undefined ? Object.keys(boards) : [wanted, ...Object.keys(boards)]
  const [chosen, setChosen] = useState<string | undefined>(initialBoardId)
  const activeId = chosen !== undefined && (boards[chosen] !== undefined || chosen === wanted) ? chosen : ids[0]
  const stored = activeId === undefined ? undefined : (boards[activeId] ?? (activeId === wanted ? EMPTY_BOARD : undefined))
  /* Presence is a conversation's: a context board announces no hand yet. */
  const ownFace = useBoardPresence({
    presence: client.presence,
    session: "session" in address ? address.session : "",
    board: "session" in address ? activeId : undefined,
    viewer,
    ...(presenceTimers === undefined ? {} : { timers: presenceTimers }),
  })
  useEffect(() => {
    onOwnFace?.(ownFace)
  }, [ownFace, onOwnFace])
  const otherHands =
    activeId === undefined || !("session" in address) ? undefined : session?.conversation?.boardViewers?.[activeId]
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, scale: 1 })
  const [refusal, setRefusal] = useState<string>()
  const [tool, setTool] = useState<Tool>("smart")
  const [color, setColor] = useState<BoardColor>("ink")
  const [gesture, setGesture] = useState<Gesture>(IDLE)
  const [pending, setPending] = useState<readonly Pending[]>([])
  const [panning, setPanning] = useState(false)
  /* The hand's own strokes on each board, with their inverses — renderer
     state, for as long as the session is on stage. */
  const [histories, setHistories] = useState<ReadonlyMap<string, History>>(new Map())
  const history = (activeId === undefined ? undefined : histories.get(activeId)) ?? EMPTY_HISTORY
  const setHistory = (board: string, next: History) =>
    setHistories((held) => new Map(held).set(board, next))
  /* A board tab under the hand: past a few px it is carried, its ghost
     following the pointer; let go past the viewport it becomes a window. */
  const tabCarry = useTabCarry<string>({
    onCarryOut:
      onCarryOut === undefined
        ? undefined
        : (id, screen) => {
            setChosen(id)
            onCarryOut(screen, id)
          },
  })
  const [editor, setEditorState] = useState<Editor>()
  /* The editor as the commit sees it: an Escape empties this before the
     textarea unmounts, so the blur that follows commits nothing. */
  const editorRef = useRef<Editor | undefined>(undefined)
  const setEditor = (next: Editor | undefined) => {
    editorRef.current = next
    setEditorState(next)
  }
  const svg = useRef<SVGSVGElement>(null)
  const [canvasViewport, setCanvasViewport] = useState(FALLBACK_VIEWPORT)
  const sheet = useRef<HTMLDivElement>(null)
  const islandRef = useRef<HTMLDivElement>(null)
  const [islandSize, setIslandSize] = useState(ISLAND_GUESS)
  const pan = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null)
  /* Fingers on the sheet, by pointer id, in screen px. Two of them are a
     pinch: the stroke the first began is dropped and the camera follows
     the pair until both lift. */
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ camera: Camera; a: { x: number; y: number }; b: { x: number; y: number }; ids: [number, number] } | null>(null)
  /* A pen on the sheet. Once one has been seen on this device the fingers
     stop drawing — one pans, two pinch, a tap picks a shape or lets the
     selection go — and while the pen is down every finger (the palm) is
     ignored outright. The pressures a stroke pressed become its width. */
  const penSeen = useRef(false)
  const penDownId = useRef<number | null>(null)
  const pressures = useRef<PressureSum>(NO_PRESSURE)
  const fingerTool = useRef<"hand" | "select" | null>(null)
  /* The pen in the air: a faint mark where the pencil would land. It moves
     at the pen's own rate, so it is placed by hand, never by a render. */
  const penDot = useRef<HTMLSpanElement | null>(null)
  const showPenDot = (at: { x: number; y: number }) => {
    const dot = penDot.current
    if (dot === null) return
    dot.style.left = `${at.x}px`
    dot.style.top = `${at.y}px`
    dot.classList.remove("hidden")
    dot.setAttribute("data-pen-hover", "")
  }
  const hidePenDot = () => {
    const dot = penDot.current
    if (dot === null) return
    dot.classList.add("hidden")
    dot.removeAttribute("data-pen-hover")
  }
  const gestureRef = useRef<Gesture>(IDLE)
  const spaceHeld = useRef(false)

  /* What the hand sent rides ahead of the snapshot: the board as drawn is
     the stored one with every unanswered patch applied. Answered ones
     (the store's revision caught up) fall away on their own. */
  const live = pending.filter((entry) => entry.board === activeId && stored !== undefined && entry.revision > stored.revision)
  const board =
    stored === undefined
      ? undefined
      : (live.reduce<BoardRecord | undefined>((held, entry) => applyOpsLocally(held, entry.ops), stored) ?? stored)
  const shapes = board?.shapes ?? []
  const byId = new Map<string, BoardShape>(shapes.map((shape) => [shape.id, shape]))
  const selection = new Set(board?.selection ?? [])
  const world: PenWorld = { shapes, selection, ends: (line) => arrowEnds(line, byId) }
  /* Whose selection this is: the agent's wears its own outline and hand. */
  const selectedBy = board?.selectedBy
  const agentSelection =
    selectedBy !== undefined && selectedBy !== "user" && "session" in selectedBy ? selectedBy.session : undefined

  /* The camera per board, for as long as the session is on stage. A board
     seen for the first time with shapes is fitted; a board the hand has
     touched — panned, zoomed, drawn on — is never fitted again on its own,
     so nothing jumps under the hand's own stroke. */
  const cameras = useRef(new Map<string, { camera: Camera; fitted: boolean; touched: boolean }>())
  const drawn = shapes.length > 0
  const viewport = () => {
    const rect = svg.current?.getBoundingClientRect()
    return rect === undefined || rect.width === 0 || rect.height === 0
      ? FALLBACK_VIEWPORT
      : { width: rect.width, height: rect.height }
  }
  useLayoutEffect(() => {
    const element = svg.current
    if (element === null) return
    const measure = () => {
      const next = viewport()
      setCanvasViewport((standing) =>
        standing.width === next.width && standing.height === next.height
          ? standing
          : next,
      )
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const touch = () => {
    if (activeId === undefined) return
    const held = cameras.current.get(activeId)
    cameras.current.set(activeId, { camera: held?.camera ?? camera, fitted: held?.fitted ?? false, touched: true })
  }
  const moveCamera = (next: Camera | ((held: Camera) => Camera)) => {
    setCamera((held) => {
      const moved = typeof next === "function" ? next(held) : next
      if (activeId !== undefined) {
        const entry = cameras.current.get(activeId)
        cameras.current.set(activeId, { camera: moved, fitted: entry?.fitted ?? false, touched: true })
      }
      return moved
    })
  }
  const fit = () => moveCamera(fitCamera(shapes, viewport()))
  const actual = () => moveCamera(actualCamera(shapes, viewport()))
  useLayoutEffect(() => {
    if (activeId === undefined || stored === undefined) return
    const held = cameras.current.get(activeId)
    if (held !== undefined && (held.fitted || held.touched || !drawn)) {
      setCamera(held.camera)
      return
    }
    const fitted = drawn ? fitCamera(stored.shapes, viewport()) : { x: 0, y: 0, scale: 1 }
    cameras.current.set(activeId, { camera: fitted, fitted: drawn, touched: held?.touched ?? false })
    setCamera(fitted)
    // The board's identity and its first shapes from another hand are the
    // two moments a fit is owed; every other change keeps the camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, drawn])

  /* The wheel, batched to one camera move per frame: a burst of notches or
     a pinch's stream renders once. Non-passive, so the page never scrolls
     under the drawing. */
  useEffect(() => {
    const element = svg.current
    if (element === null) return
    let queued: { deltaX: number; deltaY: number; zoom: boolean; at: { x: number; y: number } } | null = null
    let frame: number | null = null
    const flush = () => {
      frame = null
      const wheel = queued
      queued = null
      if (wheel !== null) moveCamera((standing) => wheelCamera(standing, wheel))
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const at = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      const zoom = event.ctrlKey || event.metaKey
      queued =
        queued === null || queued.zoom !== zoom
          ? { deltaX: event.deltaX, deltaY: event.deltaY, zoom, at }
          : { deltaX: queued.deltaX + event.deltaX, deltaY: queued.deltaY + event.deltaY, zoom, at }
      if (frame === null) {
        frame = typeof requestAnimationFrame === "function" ? requestAnimationFrame(flush) : (flush(), null)
      }
    }
    element.addEventListener("wheel", onWheel, { passive: false })
    return () => {
      element.removeEventListener("wheel", onWheel)
      if (frame !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame)
    }
    // moveCamera closes over the active board; the listener is re-bound per board.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, drawn])

  const patch = (ops: readonly BoardOp[], onBoard = activeId, remembered: "record" | HistoryEntry = "record") => {
    if (onBoard === undefined || ops.length === 0) return
    setRefusal(undefined)
    touch()
    /* A stroke is recorded against the board as rendered (pending patches
       included) so its inverse is exact; an undo/redo is the history's own
       move and is not recorded again. */
    if (remembered === "record" && onBoard === activeId && board !== undefined) {
      setHistory(onBoard, record(history, board, ops))
    }
    const sent = [...ops]
    /* The revision this patch will carry: one past the last one in flight
       on this board, or one past the store's. */
    const standing = boards[onBoard]
    const inFlight = pending.filter((entry) => entry.board === onBoard)
    const revision = Math.max(standing?.revision ?? 0, ...inFlight.map((entry) => entry.revision)) + 1
    const entry: Pending = { board: onBoard, revision, ops: sent }
    setPending((held) => [...held, entry])
    client
      .patchBoard({ ...selector, board: onBoard, ops: sent })
      .then(() => {
        if (ops.some((op) => op.op === "drop")) {
          onDropped?.(onBoard)
          setChosen(ids.find((id) => id !== onBoard))
        }
      })
      .catch((error: unknown) => {
        setPending((held) => held.filter((candidate) => candidate !== entry))
        setRefusal(error instanceof Error && error.message.length > 0 ? error.message : "refused")
        if (remembered !== "record") {
          setHistories((held) => {
            const standing = held.get(onBoard)
            return standing === undefined ? held : new Map(held).set(onBoard, dropRefused(standing, remembered))
          })
        }
      })
  }
  /* A shape the hand adds wears the palette's colour — ink is absence. */
  const coloured = (ops: readonly BoardOp[]): BoardOp[] =>
    ops.map((op) => (op.op === "add" && color !== "ink" ? { ...op, shape: { ...op.shape, color } } : op))
  const select = (ids: string[]) => patch([{ op: "select", ids }])
  /* Picking a drawing tool lets the selection go — the island would sit
     over the sheet the hand is about to draw on. Select and hand keep it;
     the eraser works on what is under the pointer, not on the selection. */
  const pickTool = (next: Tool) => {
    setTool(next)
    if (DRAWING_TOOLS.has(next) && selection.size > 0) select([])
  }
  const undo = () => {
    if (activeId === undefined || board === undefined) return
    const next = takeUndo(history, board)
    setHistory(activeId, next.history)
    if (next.ops !== undefined && next.entry !== undefined) patch(next.ops, activeId, next.entry)
  }
  const redo = () => {
    if (activeId === undefined || board === undefined) return
    const next = takeRedo(history, board)
    setHistory(activeId, next.history)
    if (next.ops !== undefined && next.entry !== undefined) patch(next.ops, activeId, next.entry)
  }
  const addBoard = () => {
    setRefusal(undefined)
    const started = startBoard(client, address)
    started.done
      .then(() => setChosen(started.id))
      .catch((error: unknown) => {
        setRefusal(error instanceof Error && error.message.length > 0 ? error.message : "refused")
      })
  }
  const removeSelection = () => {
    if (selection.size === 0) return
    patch([...selection].map((id) => ({ op: "remove", id })))
  }
  const duplicateSelection = () => {
    if (selection.size === 0) return
    const made = duplicateOps(shapes, selection)
    patch([...made.ops, { op: "select", ids: made.ids }])
  }
  /** One `set` per selected shape: the island's swatches and S·M·L·B. */
  const setSelection = (fields: Record<string, unknown>) => {
    if (selection.size === 0) return
    patch([...selection].map((id) => ({ op: "set", id, fields }) as BoardOp))
  }

  const archiveBoard = (id: string) => {
    if (boards[id] === undefined) return
    patch([{ op: "drop" }], id)
  }

  /* Screen → board: the pointer's place on the canvas, through the camera. */
  const toBoard = (event: { clientX: number; clientY: number }): BoardPoint => {
    const rect = svg.current?.getBoundingClientRect()
    const sx = event.clientX - (rect?.left ?? 0)
    const sy = event.clientY - (rect?.top ?? 0)
    return { x: (sx - camera.x) / camera.scale, y: (sy - camera.y) / camera.scale }
  }
  const toScreen = (point: BoardPoint): { left: number; top: number } => ({
    left: point.x * camera.scale + camera.x,
    top: point.y * camera.scale + camera.y,
  })

  const holdGesture = (next: Gesture) => {
    gestureRef.current = next
    setGesture(next)
  }

  /* The keys: tools by letter or digit, Escape back to select (and out of
     an editor), Delete/Backspace for the selection, ⌘A / ⌘D, arrows to
     nudge, space to pan, ⇧1 fit, ⇧0 1:1 — only while the hand is on the
     canvas, never while it types somewhere. A key the canvas takes is
     defaultPrevented so the app's own Escape (fold the stage) waits. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const target = event.target
      const typing =
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, [contenteditable], .terminal-panel, .dialog-layer") !== null
      if (event.key === "Escape") {
        if (editorRef.current !== undefined) {
          event.preventDefault()
          setEditor(undefined)
          return
        }
        if (typing) return
        if (tool !== "select") {
          event.preventDefault()
          setTool("select")
        }
        return
      }
      if (typing || board === undefined) return
      const command = event.metaKey || event.ctrlKey
      if (command && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "a") {
        event.preventDefault()
        select(shapes.map((shape) => shape.id))
        return
      }
      if (command && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "d") {
        event.preventDefault()
        duplicateSelection()
        return
      }
      if (command && !event.altKey && event.key.toLowerCase() === "z") {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
        return
      }
      if (command && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "y") {
        event.preventDefault()
        redo()
        return
      }
      if (command || event.altKey) return
      if (event.key === " ") {
        spaceHeld.current = true
        return
      }
      /* Enter on one selected linked shape opens its session — the key
         the card's press also answers to. */
      if (event.key === "Enter") {
        if (selection.size !== 1) return
        const only = shapes.find((shape) => selection.has(shape.id))
        if (only?.link === undefined) return
        event.preventDefault()
        openLinked(only)
        return
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (selection.size === 0) return
        event.preventDefault()
        removeSelection()
        return
      }
      const nudge: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }
      const step = nudge[event.key]
      if (step !== undefined) {
        if (selection.size === 0) return
        event.preventDefault()
        const by = event.shiftKey ? 10 : 1
        patch(nudgeOps(shapes, selection, step[0] * by, step[1] * by))
        return
      }
      if (event.shiftKey) {
        /* ⇧1 fits, ⇧0 is 1:1 — Excalidraw's. */
        if (event.code === "Digit1") {
          event.preventDefault()
          fit()
        } else if (event.code === "Digit0") {
          event.preventDefault()
          actual()
        }
        return
      }
      const picked = TOOLS.find((candidate) => TOOL_KEYS[candidate].includes(event.key.toLowerCase()))
      if (picked !== undefined) {
        event.preventDefault()
        pickTool(picked)
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === " ") spaceHeld.current = false
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("keyup", onKeyUp)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("keyup", onKeyUp)
    }
  })

  /* The names the canvas has seen for sessions, from every snapshot: what a
     link prints once its session has left (Q27a) — renderer memory, kept
     for as long as the session is on stage. */
  const names = useRef(new Map<string, string>())
  for (const context of contexts) {
    for (const seen of context.sessions) {
      if (seen.displayName.length > 0) names.current.set(seen.id, seen.displayName)
    }
  }
  const glanceFor = (shape: BoardShape): Glance | undefined => {
    if (shape.link === undefined) return undefined
    const linked = resolveSession?.(shape.link.session)
    if (linked !== undefined && linked.displayName.length > 0) names.current.set(linked.id, linked.displayName)
    return glanceOf(shape.link.session, linked, names.current.get(shape.link.session))
  }
  const openLinked = (shape: BoardShape) => {
    if (shape.link !== undefined) onOpenSession?.(shape.link.session)
  }
  /* The agent's name, for the presence label — the hand's own signature. */
  const agentName =
    agentSelection === undefined
      ? undefined
      : shortName(resolveSession?.(agentSelection)?.displayName ?? names.current.get(agentSelection) ?? agentSelection)

  /* One selected box wears corner handles; a multi-selection wears a
     dashed box with its own four. */
  const handled = selection.size === 1 ? shapes.find((shape) => selection.has(shape.id) && isBox(shape)) : undefined
  const handleBox = handled === undefined || !isBox(handled) ? undefined : { x: handled.x, y: handled.y, w: handled.w, h: handled.h }
  const groupBox = selection.size > 1 ? extentOf(world, selection) : undefined
  /* One selected arrow with a route of its own wears a handle per
     waypoint: grabbing one hands the route to the person. */
  const waypointArrow = waypointArrowOf(shapes, selection)

  const openEditorOn = (shape: BoardShape) => {
    if (shape.kind === "path") return
    setEditor({ kind: "shape", id: shape.id, value: shape.text ?? "" })
  }
  const commitEditor = () => {
    const standing = editorRef.current
    if (standing === undefined) return
    setEditor(undefined)
    switch (standing.kind) {
      case "shape": {
        const shape = byId.get(standing.id)
        if (shape === undefined || shape.kind === "path" || (shape.text ?? "") === standing.value) return
        patch([{ op: "set", id: standing.id, fields: { text: standing.value } }])
        return
      }
      case "place":
        if (standing.value.trim().length === 0) return
        patch(coloured([{ op: "add", shape: { id: newShapeId(), kind: "text", x: standing.at.x, y: standing.at.y, text: standing.value } }]))
        setTool("select")
        return
      case "tab": {
        const name = standing.value.trim()
        if (name.length === 0 || name === boards[standing.board]?.name) return
        patch([{ op: "rename", name }], standing.board)
        return
      }
    }
  }

  /* Where the editor lays over the drawing, in the canvas's own pixels, in
     the shape's own size and weight. */
  const editorPlace = (() => {
    if (editor === undefined || editor.kind === "tab") return undefined
    if (editor.kind === "place") return { ...toScreen(editor.at), width: 200, centered: false, px: TEXT_SIZE_PX.s, bold: false }
    const shape = byId.get(editor.id)
    const anchor = shape === undefined ? undefined : textAnchorOf(shape, byId)
    if (anchor === undefined) return undefined
    const at = toScreen(anchor.at)
    const width = anchor.box === undefined ? 200 : Math.max(80, anchor.box.w * camera.scale - 8)
    const px = shape?.kind === "text" ? TEXT_SIZE_PX[shape.size ?? "s"] : TEXT_SIZE_PX.s
    return { left: at.left, top: at.top, width, centered: shape?.kind !== "text", px, bold: shape?.kind === "text" && shape.bold === true }
  })()

  const startPan = (event: React.PointerEvent<SVGSVGElement>) => {
    pan.current = { x: event.clientX, y: event.clientY, cx: camera.x, cy: camera.y, moved: false }
    setPanning(true)
    holdGesture({ kind: "pan", from: toBoard(event) })
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const toSheet = (event: { clientX: number; clientY: number }): { x: number; y: number } => {
    const rect = svg.current?.getBoundingClientRect()
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) }
  }
  /** A finger landing: the second one turns whatever was happening into a
   *  pinch. Answers whether the press was taken by the touch hand. */
  const dropTouchHand = () => {
    touches.current.clear()
    pinch.current = null
    pan.current = null
    fingerTool.current = null
    setPanning(false)
    holdGesture(IDLE)
  }
  const touchDown = (event: React.PointerEvent<SVGSVGElement>): boolean => {
    if (event.pointerType !== "touch") return false
    /* The palm beside a pen that is down: nothing. */
    if (penDownId.current !== null) return true
    touches.current.set(event.pointerId, toSheet(event))
    if (touches.current.size < 2) {
      if (!penSeen.current) return false
      /* Pen-first: one finger is a hand on empty sheet, a pick on a shape. */
      const at = toBoard(event)
      const under = hitShape(world.shapes, at, world.ends)
      if (under === undefined) {
        fingerTool.current = "hand"
        startPan(event)
        return true
      }
      fingerTool.current = "select"
      holdGesture(penDown("select", world, { at, shift: false }))
      event.currentTarget.setPointerCapture?.(event.pointerId)
      return true
    }
    if (pinch.current === null) {
      const [first, second] = [...touches.current.entries()]
      if (first === undefined || second === undefined) return true
      pan.current = null
      setPanning(false)
      holdGesture(IDLE)
      pinch.current = { camera, a: first[1], b: second[1], ids: [first[0], second[0]] }
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
    return true
  }
  const touchMove = (event: React.PointerEvent<SVGSVGElement>): boolean => {
    if (event.pointerType !== "touch") return false
    if (penDownId.current !== null) return true
    if (!touches.current.has(event.pointerId)) return false
    touches.current.set(event.pointerId, toSheet(event))
    const standing = pinch.current
    if (standing === null) return false
    const a = touches.current.get(standing.ids[0])
    const b = touches.current.get(standing.ids[1])
    if (a !== undefined && b !== undefined) moveCamera(pinchCamera(standing, a, b))
    return true
  }
  /** A finger lifting: after a pinch, every finger of it lifts quietly. */
  const touchUp = (event: React.PointerEvent<SVGSVGElement>): boolean => {
    if (event.pointerType !== "touch") return false
    if (penDownId.current !== null) return true
    /* A finger never tracked (a palm dropped when the pen came down) has
       nothing to finish. */
    if (!touches.current.delete(event.pointerId)) return true
    if (pinch.current === null) return false
    if (touches.current.size === 0) pinch.current = null
    return true
  }
  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (editor !== undefined) return
    if (event.pointerType === "pen") {
      penSeen.current = true
      hidePenDot()
      if (touches.current.size > 0 || pinch.current !== null) dropTouchHand()
      penDownId.current = event.pointerId
      pressures.current = pressed(NO_PRESSURE, pressureOf(event))
    }
    if (touchDown(event)) return
    /* The middle button and the space bar pan whatever the tool. */
    if (event.button === 1 || (event.button === 0 && spaceHeld.current)) {
      event.preventDefault()
      startPan(event)
      return
    }
    if (event.button !== 0) return
    /* A press on a card is the card's (its click opens the session),
       never a pick or a drag of the shape under it. */
    if (((event.target as Element | null)?.closest?.("[data-glance]") ?? null) !== null) return
    const at = toBoard(event)
    /* Duck-typed on purpose: the test DOM bridges HTMLElement, not Element. */
    const handleTarget = (event.target as Element | null)?.closest?.("[data-handle]") ?? null
    const corner = handleTarget?.getAttribute("data-handle") as Corner | null
    const handle =
      handleTarget !== null && corner !== null && handled !== undefined ? { id: handled.id, corner } : undefined
    const group = handleTarget !== null && corner !== null && groupBox !== undefined ? corner : undefined
    const waypointTarget = (event.target as Element | null)?.closest?.("[data-waypoint]") ?? null
    const waypointIndex = Number(waypointTarget?.getAttribute("data-waypoint") ?? Number.NaN)
    const waypoint =
      waypointArrow !== undefined && Number.isInteger(waypointIndex)
        ? { id: waypointArrow.id, index: waypointIndex }
        : undefined
    const next = penDown(tool, world, {
      at,
      shift: event.shiftKey,
      ...(handle === undefined ? {} : { handle }),
      ...(group === undefined ? {} : { group }),
      ...(waypoint === undefined ? {} : { waypoint }),
    })
    if (next.kind === "pan") {
      startPan(event)
      return
    }
    holdGesture(next)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "pen") {
      penSeen.current = true
      if (penDownId.current === event.pointerId) {
        if (gestureRef.current.kind === "stroke") {
          pressures.current = pressed(pressures.current, pressureOf(event))
        }
      } else if (event.buttons === 0) {
        if (tool === "path" || tool === "smart") showPenDot(toSheet(event))
        else hidePenDot()
      }
    }
    if (touchMove(event)) return
    const standing = pan.current
    if (standing !== null) {
      const dx = event.clientX - standing.x
      const dy = event.clientY - standing.y
      if (!standing.moved && Math.hypot(dx, dy) < CLICK_SLOP_PX) return
      standing.moved = true
      moveCamera((held) => ({ ...held, x: standing.cx + dx, y: standing.cy + dy }))
      return
    }
    if (gestureRef.current.kind === "idle") return
    holdGesture(penMove(gestureRef.current, world, toBoard(event), event.shiftKey))
  }
  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    const pen = event.pointerType === "pen" && penDownId.current === event.pointerId
    if (pen) penDownId.current = null
    if (touchUp(event)) return
    const panned = pan.current
    pan.current = null
    const standing = gestureRef.current
    holdGesture(IDLE)
    const finger = fingerTool.current
    fingerTool.current = null
    if (panned !== null) {
      setPanning(false)
      /* A finger that landed on empty sheet and never moved lets the
         selection go. */
      if (finger === "hand" && !panned.moved && selection.size > 0) select([])
      return
    }
    const held = finger === "select" ? "select" : tool
    const effect = penUp(held, standing, world, toBoard(event))
    switch (effect.kind) {
      case "patch": {
        const width = pen ? pathWidthOfSum(pressures.current) : undefined
        const ops =
          width === undefined
            ? effect.ops
            : effect.ops.map((op) =>
                op.op === "add" && op.shape.kind === "path" ? { ...op, shape: { ...op.shape, width } } : op,
              )
        patch(coloured(effect.select === undefined ? ops : [...ops, { op: "select", ids: effect.select }]))
        if (held !== "select" && held !== "path" && held !== "smart" && held !== "eraser") setTool("select")
        return
      }
      case "select":
        select(effect.ids)
        return
      case "edit":
        setEditor({ kind: "place", at: effect.at, value: "" })
        return
      case "none":
        return
    }
  }
  const onDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (tool !== "select") return
    const shapeId = (event.target as Element | null)?.closest?.("[data-shape]")?.getAttribute("data-shape")
    const shape = shapeId === null || shapeId === undefined ? undefined : byId.get(shapeId)
    if (shape !== undefined) openEditorOn(shape)
  }

  const penWidth = penDownId.current === null ? undefined : pathWidthOfSum(pressures.current)
  const preview =
    penWidth === undefined
      ? previewOf(gesture, world)
      : previewOf(gesture, world).map((shape) => (shape.kind === "path" ? { ...shape, width: penWidth } : shape))
  const erasing = erasingOf(gesture)
  const previewed = new Set(
    gesture.kind === "move" || gesture.kind === "group"
      ? preview.map((shape) => shape.id.replace(/^preview-/, ""))
      : (gesture.kind === "resize" || gesture.kind === "waypoint") && preview.length > 0
        ? [gesture.id]
        : [],
  )
  const handleSize = HANDLE_PX / camera.scale
  const marquee = gesture.kind === "marquee" ? normalizeBox(gesture.from, gesture.to) : undefined

  /* The selection's island: 8px above the selection's box, in screen
     space, kept inside the sheet — and flipped beneath when the top has
     no room. Measured after it mounts; a guess before. */
  const selectedShapes = shapes.filter((shape) => selection.has(shape.id))
  const island = selectedShapes.length === 0 || gesture.kind !== "idle" ? undefined : boundsOf(selectedShapes)
  useLayoutEffect(() => {
    const element = islandRef.current
    if (element === null) return
    const rect = element.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0 && (rect.width !== islandSize.width || rect.height !== islandSize.height)) {
      setIslandSize({ width: rect.width, height: rect.height })
    }
  })
  const islandPlace = (() => {
    if (island === undefined) return undefined
    const sheetRect = sheet.current?.getBoundingClientRect()
    const svgRect = svg.current?.getBoundingClientRect()
    const room = {
      width: sheetRect === undefined || sheetRect.width === 0 ? FALLBACK_VIEWPORT.width : sheetRect.width,
      height: sheetRect === undefined || sheetRect.height === 0 ? FALLBACK_VIEWPORT.height : sheetRect.height,
    }
    /* The sheet's pixels are the svg's plus the strip above it. */
    const offsetY = sheetRect === undefined || svgRect === undefined ? 0 : svgRect.top - sheetRect.top
    const top = toScreen({ x: island.x, y: island.y })
    const bottom = toScreen({ x: island.x + island.w, y: island.y + island.h })
    const centerX = (top.left + bottom.left) / 2
    let left = centerX - islandSize.width / 2
    left = Math.max(ISLAND_MARGIN_PX, Math.min(room.width - islandSize.width - ISLAND_MARGIN_PX, left))
    let y = offsetY + top.top - ISLAND_MARGIN_PX - islandSize.height
    if (y < ISLAND_MARGIN_PX) y = offsetY + bottom.top + ISLAND_MARGIN_PX
    /* A foot palette (tablet, phone) keeps the sheet's bottom; the island
       stops above it rather than under it. */
    const footPalette = companion !== undefined && companion !== "tablet-portrait"
    const floor = room.height - islandSize.height - ISLAND_MARGIN_PX - (footPalette ? ISLAND_PALETTE_RESERVE_PX : 0)
    y = Math.max(ISLAND_MARGIN_PX, Math.min(floor, y))
    /* A phone-narrow sheet has no row for the whole island: it wraps. */
    return { left, top: y, narrow: room.width < ISLAND_WRAP_BELOW_PX }
  })()
  const only = selectedShapes.length === 1 ? selectedShapes[0] : undefined
  const allText = selectedShapes.length > 0 && selectedShapes.every((shape) => shape.kind === "text")
  const selectionColor = (() => {
    const colors = new Set(selectedShapes.map(colorOf))
    return colors.size === 1 ? [...colors][0] : undefined
  })()
  const textSize = allText ? (selectedShapes[0] as Extract<BoardShape, { kind: "text" }>).size ?? "s" : undefined
  const textBold = allText && selectedShapes.every((shape) => shape.kind === "text" && shape.bold === true)

  /* Under a finger the tabs stand 44px tall; a pointer keeps the 26px row. */
  const tabPress = companion === undefined ? "h-[26px]" : "h-11"
  const tabSquare = companion === undefined ? "size-[26px]" : "size-11"
  const cursorKey = panning ? "panning" : spaceHeld.current || tool === "hand" ? "hand" : tool
  const shapePointer = tool === "select" ? "cursor-move" : "cursor-pointer"
  const presenceBox = agentSelection === undefined || selectedShapes.length === 0 ? undefined : boundsOf(selectedShapes)
  const cameraViewport = [
    -camera.x / camera.scale,
    -camera.y / camera.scale,
    canvasViewport.width / camera.scale,
    canvasViewport.height / camera.scale,
  ].join(" ")

  return (
    <section className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col" aria-label="Board" data-tool={cursorKey}>
      <div
        ref={sheet}
        className="relative mx-2.5 mt-1.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[10px] border border-[color:color-mix(in_srgb,var(--color-line)_12%,transparent)] bg-board-paper bg-[radial-gradient(circle,var(--color-board-grid)_0_1px,transparent_1.2px)] bg-[length:20px_20px]"
      >
        {/* A window drawing its own strip turns this one off. */}
        {tabs ? (
        <div className="flex flex-none items-center gap-0.5 overflow-x-auto px-2.5 pt-1.5">
          <div role="tablist" aria-label="Boards" className="flex min-w-0 items-center gap-0.5">
            {ids.map((id) =>
              editor?.kind === "tab" && editor.board === id ? (
                <input
                  key={id}
                  className={`${tabPress} w-[140px] shrink-0 rounded-control border border-accent-line bg-transparent px-2 text-note font-medium text-ink outline-none`}
                  aria-label="Board name"
                  autoFocus
                  value={editor.value}
                  onInput={(event) => setEditor({ ...editor, value: event.currentTarget.value })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault()
                      commitEditor()
                    }
                  }}
                  onBlur={commitEditor}
                />
              ) : (
                <span key={id} className="inline-flex shrink-0 items-center gap-px">
                  <button
                    type="button"
                    role="tab"
                    className={`inline-flex ${tabPress} max-w-[280px] cursor-pointer items-center gap-1 rounded-control border border-transparent bg-transparent pl-2 pr-1.5 text-note font-medium text-muted transition-colors hover:bg-chip-bg hover:text-ink aria-selected:border-hairline aria-selected:text-ink`}
                    aria-selected={id === activeId}
                    {...tabCarry.handlersFor(id, () => setChosen(id))}
                    onDoubleClick={() => setEditor({ kind: "tab", board: id, value: boards[id]?.name ?? "" })}
                  >
                    <span className="overflow-hidden text-ellipsis whitespace-nowrap">{boards[id]?.name ?? id}</span>
                  </button>
                  {id === activeId ? (
                    <button
                      type="button"
                      className={`${QUIET_PRESS} relative ${tabSquare} opacity-55 hover:opacity-100 focus-visible:opacity-100`}
                      aria-label={`Archive board ${boards[id]?.name ?? id}`}
                      title={`Archive board ${boards[id]?.name ?? id}`}
                      onClick={() => archiveBoard(id)}
                    >
                      <Archive size={11} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  ) : null}
                </span>
              ),
            )}
          </div>
          <AddBoardButton onPress={addBoard} />
          {tabCarry.ghost === null ? null : (
            <span
              ref={tabCarry.ghostRef}
              className="workspace-drag-ghost"
              aria-hidden="true"
              data-board-tab-ghost={tabCarry.ghost.key}
              style={{
                left: tabCarry.ghost.x,
                top: tabCarry.ghost.y,
                width: tabCarry.ghost.width,
                height: tabCarry.ghost.height,
              }}
            >
              {boards[tabCarry.ghost.key]?.name ?? tabCarry.ghost.key}
            </span>
          )}
        </div>
        ) : null}
        <div className="relative flex min-h-0 flex-1">
          <svg
            ref={svg}
            className={`block min-h-0 w-full flex-1 touch-none select-none ${CURSOR_OF[cursorKey] ?? "cursor-default"}`}
            role="img"
            aria-label={board?.name ?? activeId ?? "empty"}
            data-board={activeId}
            viewBox={cameraViewport}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            /* The browser taking the touch back (a system gesture): the
               stroke in flight is dropped, nothing is sent. */
            onPointerCancel={(event) => {
              touches.current.delete(event.pointerId)
              if (touches.current.size === 0) pinch.current = null
              if (penDownId.current === event.pointerId) penDownId.current = null
              fingerTool.current = null
              pan.current = null
              setPanning(false)
              holdGesture(IDLE)
            }}
            onPointerLeave={hidePenDot}
            onDoubleClick={onDoubleClick}
          >
            <defs>
              {BOARD_COLORS.map((head) => (
                <marker
                  key={head}
                  id={`board-arrowhead-${head}`}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="8"
                  markerHeight="8"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" className={`${FILL_OF[head]} stroke-none`} />
                </marker>
              ))}
            </defs>
            {shapes.map((shape) => {
              if (previewed.has(shape.id)) return null
              const glance = glanceFor(shape)
              return (
                <Shape
                  key={shape.id}
                  shape={shape}
                  byId={byId}
                  selected={selection.has(shape.id)}
                  presence={agentSelection !== undefined}
                  scale={camera.scale}
                  pointer={shapePointer}
                  {...(glance === undefined ? {} : { glance, onOpen: () => openLinked(shape) })}
                  erasing={erasing.has(shape.id)}
                />
              )
            })}
            {preview.map((shape) => (
              <Shape key={shape.id} shape={shape} byId={byId} selected={false} preview scale={camera.scale} />
            ))}
            {presenceBox === undefined || agentName === undefined ? null : (
              <text
                data-presence={agentSelection}
                x={presenceBox.x}
                y={presenceBox.y - 6 / camera.scale}
                className="fill-positive-text font-hand pointer-events-none stroke-none"
                style={{ fontSize: 19 }}
              >
                {`${agentName} · selected`}
              </text>
            )}
            {marquee === undefined ? null : (
              <rect
                data-marquee=""
                className="pointer-events-none fill-selection stroke-accent stroke-1"
                strokeDasharray="4 3"
                x={marquee.x}
                y={marquee.y}
                width={marquee.w}
                height={marquee.h}
              />
            )}
            {groupBox === undefined || gesture.kind !== "idle" || agentSelection !== undefined ? null : (
              <rect
                data-group-box=""
                className="pointer-events-none fill-none stroke-accent-line stroke-1"
                strokeDasharray="4 3"
                x={groupBox.x}
                y={groupBox.y}
                width={groupBox.w}
                height={groupBox.h}
              />
            )}
            {(handleBox ?? groupBox) === undefined || gesture.kind !== "idle" || agentSelection !== undefined
              ? null
              : Object.entries(cornersOf((handleBox ?? groupBox)!)).map(([corner, point]) => (
                  <rect
                    key={corner}
                    data-handle={corner}
                    className={`fill-paper stroke-accent stroke-1 ${corner === "ne" || corner === "sw" ? "cursor-nesw-resize" : "cursor-nwse-resize"}`}
                    x={point.x - handleSize}
                    y={point.y - handleSize}
                    width={handleSize * 2}
                    height={handleSize * 2}
                  />
                ))}
            {/* A routed arrow's waypoints: grab one and the route is the
                person's own from then on. */}
            {waypointArrow === undefined || gesture.kind !== "idle" || agentSelection !== undefined
              ? null
              : (waypointArrow.points ?? []).map((point, index) => (
                  <rect
                    key={index}
                    data-waypoint={index}
                    className="cursor-move fill-paper stroke-accent stroke-1"
                    x={point.x - handleSize}
                    y={point.y - handleSize}
                    width={handleSize * 2}
                    height={handleSize * 2}
                  />
                ))}
          </svg>
          <span
            ref={penDot}
            aria-hidden="true"
            className="pointer-events-none absolute hidden size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink/40"
          />
        </div>
        {/* The other hands stand under the zoom pill, never on it — both
            anchor to the sheet's corner, the pill at 42, the hands below. */}
        {viewer !== undefined && chips ? (
          <BoardViewerChips
            viewers={otherHands}
            self={ownFace ?? viewer}
            className="pointer-events-none absolute right-3 top-[74px] z-[2] flex items-center gap-1.5"
          />
        ) : null}
        {board === undefined ? null : (
          <div className="pointer-events-none absolute right-3 top-[42px] z-[2] flex items-center gap-2 rounded-control border border-hairline bg-[color-mix(in_srgb,var(--color-surface)_92%,transparent)] px-2 py-1 font-mono text-fact text-muted">
            <button type="button" className="pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-muted hover:text-accent" aria-label="Fit the drawing" title="Fit — ⇧1" onClick={fit}>
              <Maximize size={13} strokeWidth={1.8} aria-hidden="true" />
              fit
            </button>
            <span aria-hidden="true">·</span>
            <button type="button" className="pointer-events-auto cursor-pointer border-0 bg-transparent p-0 text-ink hover:text-accent" aria-label="Zoom to 100%" title="1:1 — ⇧0" data-zoom={Math.round(camera.scale * 100)} onClick={actual}>
              {`${Math.round(camera.scale * 100)}%`}
            </button>
          </div>
        )}
        {islandPlace === undefined || editor !== undefined ? null : (
          <div
            ref={islandRef}
            className={`absolute z-[2] inline-flex items-center gap-3 rounded-card border border-hairline bg-surface px-3 py-1.5 shadow-float ${
              islandPlace.narrow ? "max-w-[calc(100%-16px)] flex-wrap justify-center gap-y-1.5" : "whitespace-nowrap"
            }`}
            role="toolbar"
            aria-label="Selection"
            data-island-narrow={islandPlace.narrow ? "" : undefined}
            style={{ left: islandPlace.left, top: islandPlace.top }}
          >
            <span className="font-mono text-fact text-muted">
              {only?.link !== undefined ? `${("text" in only && only.text !== undefined && only.text.length > 0 ? only.text : only.id)} · linked` : `${selectedShapes.length} selected`}
            </span>
            <span className={ISLAND_BAR} aria-hidden="true" />
            <Swatches current={selectionColor} onPick={(picked) => setSelection({ color: picked })} />
            <span className={ISLAND_BAR} aria-hidden="true" />
            {allText ? (
              <>
                {(["s", "m", "l"] as const).map((size) => (
                  <button
                    key={size}
                    type="button"
                    className={`${ISLAND_VERB} ${textSize === size ? "" : "opacity-55"}`}
                    aria-label={`Text size ${size.toUpperCase()}`}
                    aria-pressed={textSize === size}
                    onClick={() => setSelection({ size })}
                  >
                    {size.toUpperCase()}
                  </button>
                ))}
                <button
                  type="button"
                  className={`${ISLAND_VERB} font-extrabold ${textBold ? "" : "text-muted"}`}
                  aria-label="Bold"
                  aria-pressed={textBold}
                  onClick={() => setSelection({ bold: !textBold })}
                >
                  B
                </button>
                <span className={ISLAND_BAR} aria-hidden="true" />
              </>
            ) : null}
            {only?.link === undefined ? null : (
              <button type="button" className={ISLAND_VERB} onClick={() => openLinked(only)}>
                Open
              </button>
            )}
            {/* One selected shape can be linked to a session (Q24b): the
                picker's choice is one `link` op; a linked shape offers
                Relink, whose menu leads with Unlink. */}
            {only === undefined ? null : (
              <LinkPicker
                className={ISLAND_VERB}
                label={only.link === undefined ? "Link" : "Relink"}
                contexts={contexts}
                owner={"session" in address ? address.session : ""}
                {...(only.link === undefined ? {} : { current: only.link.session, onUnlink: () => patch([{ op: "unlink", id: only.id }]) })}
                onChoose={(picked) => {
                  patch(
                    only.link === undefined
                      ? [{ op: "link", id: only.id, session: picked }]
                      : [
                          { op: "unlink", id: only.id },
                          { op: "link", id: only.id, session: picked },
                        ],
                  )
                }}
              />
            )}
            <button type="button" className={ISLAND_VERB} aria-label="Duplicate" title="Duplicate — ⌘D" onClick={duplicateSelection}>
              Duplicate
            </button>
            <button type="button" className={`${ISLAND_VERB} text-error-text hover:text-error-text`} aria-label="Delete" title="Delete — ⌫" onClick={removeSelection}>
              Delete
            </button>
          </div>
        )}
        {editor === undefined || editor.kind === "tab" || editorPlace === undefined ? null : (
          <textarea
            className={`absolute z-[2] m-0 resize-none rounded-[3px] border border-accent-line bg-paper px-1 py-0.5 font-sans text-ink outline-none${
              editorPlace.centered ? " -translate-x-1/2 -translate-y-1/2 text-center" : ""
            }${editorPlace.bold ? " font-semibold" : ""}`}
            aria-label="Shape text"
            autoFocus
            rows={1}
            style={{
              left: editorPlace.left,
              top: editorPlace.top + (sheet.current === null || svg.current === null ? 0 : svg.current.getBoundingClientRect().top - sheet.current.getBoundingClientRect().top),
              width: editorPlace.width,
              fontSize: editorPlace.px * camera.scale,
              lineHeight: `${LINE_OF(editorPlace.px) * camera.scale}px`,
            }}
            value={editor.value}
            onInput={(event) => setEditor({ ...editor, value: event.currentTarget.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault()
                commitEditor()
              }
            }}
            onBlur={commitEditor}
          />
        )}
        {board === undefined ? null : (
          <Palette
            tool={tool}
            onPick={pickTool}
            color={color}
            onColor={setColor}
            history={history}
            onUndo={undo}
            onRedo={redo}
            {...(companion === undefined ? {} : { companion })}
          />
        )}
        {refusal === undefined ? null : (
          <p className="absolute bottom-2.5 left-3 z-[2] m-0 font-mono text-meta text-error-text" role="alert">
            {refusal}
          </p>
        )}
      </div>
    </section>
  )
}

export { isLineKind }
