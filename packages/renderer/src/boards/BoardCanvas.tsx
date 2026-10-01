/**
 * The Board: a conversation's boards, drawn — and drawn on.
 *
 * (Not Home — `board-*` in this tree is the app's main canvas of station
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
 * first shown, and again only when the hand asks (the zoom pill, ⇧1). A
 * desk's board opens on its width instead, and a host may point the
 * camera at one shape — framed and marked for a moment, once per nonce.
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
 * The person's comments (D1–D3) ride the same snapshot: `board.comments`
 * holds every draft, sent and resolved comment, and the canvas draws a pin
 * for each at the point it was made — on the shape as it stands now, on
 * the element inside an HTML page, at the point it was pressed — under
 * every tool. The Comment tool (N)
 * turns a press on a shape, or a tap on an element, into a composer beside
 * the pin; the panel beside the sheet lists the batch and sends it to one
 * session as one message. Every verb is `board.comments.*`, every answer
 * is the next snapshot; nothing about a comment lives on this device.
 *
 * Print voice throughout: thin firm strokes over the sheet's own dot grid,
 * mono facts, the hand only where the agent speaks. An empty board is
 * empty. Everything here is utilities over the design system's tokens —
 * there is no stylesheet behind this file.
 */

import { HtmlShape, type HtmlElementTarget, type HtmlFrame, type HtmlPointerFacts, type HtmlShapeHooks, type HtmlWheelFacts } from "./HtmlShape"
import { CommentBar, CommentComposer, CommentPanel, CommentPins, panelReserveOf, type CommentNames, type PinView } from "./BoardComments"
import { boxOf, PIN_PX, PIN_STEP_PX, PIN_STEP_TOUCH_PX, pinAnchor, spreadPins, targetDetail, targetLabel } from "./board-comment-layout"
import { strokeHaloOf } from "./bind-halo"
import type { BoardComment, BoardCommentState, BoardCommentTarget } from "../../../boards/src/board-comments"
import { boardArrowLabel, boardShapeBounds } from "../../../boards/src/board-layout"
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react"
import { flushSync } from "react-dom"

import {
  BoardTabs,
  Island,
  IslandKey,
  IslandRule,
  IslandSwatch,
  IslandVerb,
  Menu,
  Presence,
  ProgramFace,
  SWATCHES,
  Toast,
  PHONE_STRIP_BOTTOM,
  ToolStrip,
  ZoomPill,
  useDismiss,
  type MenuItem,
  type SwatchName,
} from "../../../kit/src/index"
import {
  BOARD_CARD_DRAG_TYPE,
  CARD_DROP_BOX,
  cardDropKind,
  cardKindType,
  carriedCardOf,
  type CarriedCard,
} from "../../../kit/src/board-card"
import type { ToolName } from "../../../kit/src/icons"
import { edgeBandOf, edgeOf, type WindowEdge } from "../sheet/detach"
import { ISLAND_WORD, islandModelOf, type IslandVerb as IslandVerbName } from "../sheet/island-verbs"
import { linkOpeningOf } from "../sheet/link-open"
import { sheetCommandOf, TOOL_GLYPH, type SheetFocus } from "../sheet/sheet-keys"
import type { BoardFocus, SessionOpening } from "../../../kit/src/index"

import {
  BOARD_PATH_WIDTH_DEFAULT,
  BOARD_MAX_MERMAID_CHARS,
  BOARD_PATH_WIDTH_MAX,
  isLineKind,
  renderedArrowRoute,
  type BoardAnchor,
  type BoardColor,
  type BoardFileSource,
  type BoardPoint,
  type BoardRecord,
  type BoardShape,
  type BoardTextSize,
  routeMidpoint,
} from "../../../boards/src/board-geometry"
import {
  BOARD_LINK_TITLE,
  BOARD_BOX_TEXT_INSET_PX,
  TEXT_SHAPE_MAX_WIDTH_PX,
  wrapBoardText,
  BOARD_TEXT_LINE_OF,
  BOARD_TEXT_SIZE_PX,
  boxTextLines,
  textShapeLines,
} from "../../../boards/src/board-text"
import type { BoardOp } from "../../../tend/src/index"
import type {
  BoardAddress,
  TendBoardStation,
  TendBoardSession,
  TendBoardViewerFace,
  TendBoardViewerIdentity,
  TendClientPort,
} from "../../../protocol/src/client"
import { TAB_DRAG_SLOP_PX } from "./own-window"
import { nextBoardName, selectorOf, startBoard } from "./board-commands"
import { applyOpsLocally, boardPainter, type PendingPatch } from "./apply-ops"
import { boardLineDrawing } from "../../../boards/src/board-line-ends"
import { EndsControl, endsModelOf, LineHeads, setEndsOps, swapEndsOps, toggleDashOps } from "./line-ends"
import { BoardViewerChips } from "./BoardHands"
import { useBoardPresence, type PresenceTimers } from "./presence"
import { probeFromSearch, type ProbeMode } from "./pen-probe"
import { PenProbe, type ProbeFrames } from "./PenProbe"
import { animationFrame, frameRouter, liveBoardOf, type ArrowRouter, type FrameRequest } from "./live-edit"
import { routeArrow as routeArrowAmong } from "../../../boards/src/board-route"
import { type BoardCompanion } from "../../../kit/src/screen"
import { ownerSessionIdOf } from "../stations/owned-station"
import { fitLine, glanceOf, sessionStateWord, type Glance } from "./glance"
import { LinkPicker } from "./LinkPicker"
import { DiagramCache } from "./diagram-cache"
import { useDiagramTheme } from "./diagram-appearance"
import { isDoubleTap, type Tap } from "./double-tap"
import { mermaidRenderer, SOURCE_TOO_LONG, type DiagramRenderer } from "./mermaid-render"
import { DIAGRAM_EMPTY_REFUSAL, DIAGRAM_SHEET_SHARE, diagramPanelPlace, MermaidEditor, type DiagramEditorPlace } from "./MermaidEditor"
import { diagramErrorLine, MermaidFace, useDiagram, type DiagramSurface } from "./MermaidShape"
import { boxesTouch, shownBox } from "./on-screen"
import { REQUEST_BODY_BOUND } from "../../../protocol/src/request-limits"
import {
  deletesLegacyMermaid,
  dropRefused,
  EMPTY_HISTORY,
  record,
  takeRedo,
  takeUndo,
  type History,
  type HistoryEntry,
} from "./history"
import {
  bindTargetOf,
  cornersOf,
  doublePressOf,
  duplicateOps,
  endpointLineOf,
  erasingOf,
  extentOf,
  IDLE,
  isBox,
  isLine,
  isLiveEdit,
  isResizable,
  isFramed,
  newShapeId,
  normalizeBox,
  nudgeOps,
  hitIn,
  penCancel,
  penDown,
  penMove,
  penResnap,
  penUp,
  pointerOf,
  previewOf,
  reachFor,
  screenToBoard,
  slopAt,
  stillPressedShape,
  waypointArrowOf,
  type Corner,
  type End,
  type Ends,
  type Gesture,
  type PenWorld,
  type Press,
  type Tool,
} from "./pen"
import { groupOps, newGroupId, ungroupOps } from "./groups"
import { snapTargets } from "./snap"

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
/** How the handles are sized: for a mouse's precise tip, or for a
 *  fingertip's and a pencil's (BD-10). */
type HandleHand = "fine" | "coarse"
/** A handle's visible square, in screen pixels whatever the zoom: small
 *  under a mouse, larger under a finger or a pen so the person can see
 *  what they can grab (Freeform and tldraw draw larger handles on touch). */
const HANDLE_PX: Readonly<Record<HandleHand, number>> = { fine: 7, coarse: 12 }
/** The invisible zone each handle is grabbed by, in screen pixels: 24 for
 *  a mouse, 44 — Apple's minimum target — for a finger or a pen. */
const HANDLE_HIT_PX: Readonly<Record<HandleHand, number>> = { fine: 24, coarse: 44 }
/** The hand the first paint sizes handles for, before anything presses:
 *  the screen's own primary pointer. */
const firstHandleHand = (): HandleHand =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches ? "coarse" : "fine"
/** A press that travels less than this on screen is a click, not a pan. */
const CLICK_SLOP_PX = 3
/** The room the island keeps from the sheet's edge, and from the selection. */
const ISLAND_MARGIN_PX = 8
/** The island's foot above the selection (drawn 16). */
const ISLAND_GAP_PX = 16
/* The tools that put something on the sheet. */
const DRAWING_TOOLS: ReadonlySet<Tool> = new Set<Tool>(["rect", "diamond", "ellipse", "arrow", "line", "path", "smart", "text"])
/** The tools in which the pen always inks: no press, tap or double-tap of
 *  it picks or edits (BD-04). */
const INK_TOOLS: ReadonlySet<Tool> = new Set<Tool>(["path", "smart", "eraser"])
/** Under this sheet width the island wraps to more than one row. */
/** The room a foot palette (44px presses, its own margins) takes at the sheet's bottom. */
const ISLAND_PALETTE_RESERVE_PX = 72
/** What the island measures before it has been measured. */
const ISLAND_GUESS = { width: 320, height: 32 }

/** Text: the sizes a text shape may wear, in board px; the line height
 *  follows the smallest one's 12/14. Absent is `s` — today's 12px. Both
 *  are the board's own, shared with the image so the same words land in
 *  the same places on the canvas and in `board.read({ as: "image" })`. */
export const TEXT_SIZE_PX: Record<BoardTextSize, number> = BOARD_TEXT_SIZE_PX
const LINE_OF = BOARD_TEXT_LINE_OF
const LABEL_LINE_PX = LINE_OF(TEXT_SIZE_PX.s)

/** The colours a shape may wear — names, resolved per appearance by the
 *  tokens. The palette's current one is what the next shape takes. */
export const BOARD_COLORS: readonly BoardColor[] = ["ink", "accent", "green", "amber", "brick", "muted"]
const STROKE_OF: Record<BoardColor, string> = {
  ink: "stroke-board-ink",
  accent: "stroke-board-accent",
  green: "stroke-board-green",
  amber: "stroke-board-amber",
  brick: "stroke-board-brick",
  muted: "stroke-board-muted",
}
const FILL_OF: Record<BoardColor, string> = {
  ink: "fill-board-ink",
  accent: "fill-board-accent",
  green: "fill-board-green",
  amber: "fill-board-amber",
  brick: "fill-board-brick",
  muted: "fill-board-muted",
}
const colorOf = (shape: BoardShape): BoardColor => shape.color ?? "ink"

/** The wire's colour names against the kit's swatches (brick is the red,
 *  muted the faint). */
const SWATCH_OF: Readonly<Record<BoardColor, SwatchName>> = {
  ink: "ink",
  accent: "accent",
  green: "green",
  amber: "amber",
  brick: "red",
  muted: "faint",
}
const COLOR_OF_SWATCH: Readonly<Record<SwatchName, BoardColor>> = {
  ink: "ink",
  accent: "accent",
  green: "green",
  amber: "amber",
  red: "brick",
  faint: "muted",
}
const TOOL_OF_GLYPH: Readonly<Record<ToolName, Tool>> = {
  select: "select",
  hand: "hand",
  smart: "smart",
  rect: "rect",
  diamond: "diamond",
  ellipse: "ellipse",
  arrow: "arrow",
  line: "line",
  pencil: "path",
  text: "text",
  eraser: "eraser",
  comment: "comment",
}

type Camera = { readonly x: number; readonly y: number; readonly scale: number }

export { newBoardId, nextBoardName, selectorOf, startBoard } from "./board-commands"

/** A board asked for by id before its first stroke: empty, revision 0, so
 *  the sheet draws and the first patch creates it (with `create`). */
const EMPTY_BOARD: BoardRecord = { revision: 0, shapes: [] }
/** A holder with no boards yet: one value across renders. */
const NO_BOARDS: Readonly<Record<string, BoardRecord>> = {}
const boardFrom = (boards: Readonly<Record<string, BoardRecord>>, id: string): BoardRecord | undefined =>
  Object.hasOwn(boards, id) ? boards[id] : undefined

/* The state word lives with the glance now; the canvas still exports it. */
export { sessionStateWord }

/** The glance's dot radius and the gap to its text, in board units. */
const GLANCE_DOT_R = 3
const GLANCE_GAP = 5

/* ————— geometry ————— */

type Box = { x: number; y: number; w: number; h: number }
type Place = { center: BoardPoint; box?: Box; kind?: "rect" | "ellipse" | "diamond" | "file" | "html" | "mermaid" }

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
    /* A file card is a rect to a line: it stops at the card's side. The
       three drawn kinds keep their OWN, because `edgeToward` clips an
       ellipse at its rim and a diamond at its facet, and a shared literal
       here gave all four the rectangle's corner (review, #115). A diagram's
       box is a rect to a line as well (BD-53). */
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
 *  paths by their points, text by a nominal line. Nothing = undefined.
 *  A line's anchors and its label resolve against `board` — the whole
 *  board, for a selection's box: an arrow bound to boxes that are not
 *  selected still has its ends (BD-58). */
export const boundsOf = (shapes: readonly BoardShape[], board: readonly BoardShape[] = shapes): Box | undefined => {
  const byId = new Map(board.map((shape) => [shape.id, shape]))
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
      case "html":
      case "file":
      case "mermaid":
        take(shape.x, shape.y)
        take(shape.x + shape.w, shape.y + shape.h)
        break
      case "text": {
        const bounds = boardShapeBounds(shape)
        if (bounds !== undefined) { take(bounds.x0, bounds.y0); take(bounds.x1, bounds.y1) }
        break
      }
      case "path":
        for (const point of shape.points) take(point.x, point.y)
        break
      case "arrow":
      case "line": {
        const route = arrowRoute(shape, byId)
        if (route === undefined) break
        for (const point of route) take(point.x, point.y)
        if (shape.text) {
          const label = boardArrowLabel(shape, routeMidpoint(route), board)
          take(label.x - label.width / 2, label.y - label.height / 2)
          take(label.x + label.width / 2, label.y + label.height / 2)
        }
        break
      }
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return undefined
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) }
}

/** Where the selection's island stands on the sheet (h4), in screen px:
 *  its left edge on the selection's handle (4px out) and its foot clear
 *  of the mouse or touch handle zone — flipped beneath when the top has no room —
 *  kept inside the sheet and above the tool strip. `size` is the island as
 *  it last stood; `natural` its one row's width, measured while unwrapped
 *  (the island's box is `w-max`, so an island placed near the sheet's
 *  right edge still measures its whole row, not the room left beside it).
 *  It wraps (`narrow`, ledger 180 a) when that row would not fit the sheet,
 *  and a wrapped island is held to the sheet's width (`maxWidth`). */
export const islandPlaceOf = (
  selection: { readonly top: { left: number; top: number }; readonly bottom: { left: number; top: number } },
  room: { readonly width: number; readonly height: number },
  size: { readonly width: number; readonly height: number },
  natural: number,
  hand: HandleHand = "fine",
): { left: number; top: number; narrow: boolean; maxWidth: number } => {
  const maxWidth = Math.max(0, room.width - 2 * ISLAND_MARGIN_PX)
  const narrow = natural > maxWidth
  const width = Math.min(size.width, maxWidth)
  let left = selection.top.left - HANDLE_PX.fine / 2
  left = Math.max(ISLAND_MARGIN_PX, Math.min(room.width - width - ISLAND_MARGIN_PX, left))
  const gap = Math.max(ISLAND_GAP_PX, HANDLE_HIT_PX[hand] / 2)
  let y = selection.top.top - gap - size.height
  if (y < ISLAND_MARGIN_PX) y = selection.bottom.top + gap
  /* The tool strip keeps the sheet's foot; the island stops above it. */
  const floor = room.height - size.height - ISLAND_MARGIN_PX - ISLAND_PALETTE_RESERVE_PX
  y = Math.max(ISLAND_MARGIN_PX, Math.min(floor, y))
  return { left, top: y, narrow, maxWidth }
}

/** The camera that shows the whole drawing with a margin, centered, zoom
 *  clamped to [ZOOM_MIN, FIT_ZOOM_MAX]. An empty drawing is the origin at 1:1. */
export const fitCamera = (
  shapes: readonly BoardShape[],
  viewport: { width: number; height: number },
): Camera => {
  const box = boundsOf(shapes)
  if (box === undefined) return { x: 0, y: 0, scale: 1 }
  return frameCamera(box, viewport)
}

/** The camera that shows one box with the fit's margin, centered, zoom
 *  clamped as a fit's is — a shape or an element framed on request. */
export const frameCamera = (
  box: Box,
  viewport: { width: number; height: number },
): Camera => {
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

/** The camera that fits the drawing's width to the sheet, so only its
 *  height can overflow: a drawing taller than the sheet opens at its top
 *  and scrolls down; one that fits stands centered. Zoom clamped as a
 *  fit's is. An empty drawing is the origin at 1:1. */
export const widthCamera = (
  shapes: readonly BoardShape[],
  viewport: { width: number; height: number },
): Camera => {
  const box = boundsOf(shapes)
  if (box === undefined) return { x: 0, y: 0, scale: 1 }
  const room = Math.max(1, viewport.width - FIT_MARGIN_PX * 2)
  const scale = Math.min(FIT_ZOOM_MAX, Math.max(ZOOM_MIN, box.w > 0 ? room / box.w : FIT_ZOOM_MAX))
  const isTaller = box.h * scale > viewport.height - FIT_MARGIN_PX * 2
  return {
    scale,
    x: (viewport.width - box.w * scale) / 2 - box.x * scale,
    y: isTaller ? FIT_MARGIN_PX - box.y * scale : (viewport.height - box.h * scale) / 2 - box.y * scale,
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

export { companionOf, type BoardCompanion } from "../../../kit/src/screen"



/** The pressures a stroke pressed so far, as a running sum — the width is
 *  wanted once, at the pen's lift, and the preview reads it off two numbers
 *  rather than the whole stroke on every sample. */
type PressureSum = { sum: number; count: number }

const NO_PRESSURE: PressureSum = { sum: 0, count: 0 }

const NO_SESSIONS: ReadonlySet<string> = new Set()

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
const textAnchorOf = (shape: BoardShape, painted: Painted): { at: BoardPoint; box?: Box } | undefined => {
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
      return { at: { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 }, box: { x: shape.x, y: shape.y, w: shape.w, h: shape.h } }
    case "text":
      return { at: { x: shape.x, y: shape.y } }
    case "arrow":
    case "line": {
      const route = arrowRoute(shape, painted.byId)
      if (route === undefined) return undefined
      const label = boardArrowLabel(shape, routeMidpoint(route), painted.shapes)
      return { at: { x: label.x, y: label.y } }
    }
    case "path":
    /* A card's words are not the author's: they are the file's own name
       and the lines it points at. An HTML page and a diagram keep their
       own source in their editors (BD-53). */
    case "html":
    case "file":
    case "mermaid":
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
        halo ? " [paint-order:stroke] stroke-surface stroke-[4]" : " stroke-none"
      }`}
      xmlSpace="preserve"
      style={{ fontSize: px, whiteSpace: "pre", tabSize: 4 }}
    >
      {lines.map((held, index) => (
        <tspan key={index} x={x} y={start + index * line}>
          {held}
        </tspan>
      ))}
    </text>
  )
}

const DOT_OF: Record<Glance["tone"], string | null> = {
  running: "fill-green stroke-green",
  stopping: "fill-none stroke-muted",
  "needs-you": "fill-amber stroke-amber",
  settled: "fill-green stroke-green",
  resting: null,
  gone: null,
}
const GLANCE_TEXT = "fill-muted font-mono font-semibold stroke-none"

/** The dot before a glance's word: drawn only when something is going on
 *  (ledger 322) — a resting or gone session keeps the dot's room and draws nothing. */
const GlanceDot = ({ tone, x, y, stroke }: { readonly tone: Glance["tone"]; readonly x: number; readonly y: number; readonly stroke: string }) => {
  const look = DOT_OF[tone]
  if (look === null) return null
  return <circle className={`${look} ${stroke}`} cx={x} cy={y} r={GLANCE_DOT_R} />
}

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
      <GlanceDot tone={glance.tone} x={left + GLANCE_DOT_R} y={y} stroke="stroke-[1.25]" />
      <text x={left + GLANCE_DOT_R * 2 + GLANCE_GAP} y={y} textAnchor="start" dominantBaseline="middle" className={GLANCE_TEXT} style={{ fontSize: 10.5 }}>
        {text}
      </text>
    </g>
  )
}

/** The card inside a linked box (page 4 linked_card): the box's own words
 *  as the title · the session's name · dot + word (+ age when the wire
 *  carries one) · the agent's hand line — left-aligned inside the box's
 *  8×10 padding, as much as the box has room for; the whole box is the
 *  door. Sizes from gen_links.py. */
const CARD_PAD_X = BOARD_LINK_TITLE.insetX
const CARD_PAD_Y = BOARD_LINK_TITLE.insetY
const CARD_TITLE_PX = BOARD_LINK_TITLE.px
const CARD_NAME_PX = 12
const CARD_STATE_PX = 11.5
const CARD_HAND_PX = 12.5
const CARD_LINE = (px: number): number => Math.round(px * 1.4 * 10) / 10
/** A sans line's width at `px`, as the card budgets it: SANS_EM of the size per character. */
const SANS_EM = 0.6
const sansWidth = (text: string, px: number): number => text.length * px * SANS_EM
/* fitLine counts in the glance's mono units (GLANCE_CHAR_PX per char). */
const cutTo = (text: string, px: number, room: number): string => fitLine(text, Math.max(0, (room * 6.3) / (px * SANS_EM)))

type CardFace = { readonly width: number; readonly effort: boolean }
type CardLine = { readonly kind: "title" | "name" | "subtitle" | "state" | "hand"; readonly text: string; readonly px: number; readonly gap: number; readonly face?: CardFace }

const CARD_FACE_GAP = 6
/** Below this the face would print its mark alone, cut: the row keeps the word. */
const CARD_FACE_MIN_W = 28
/** The open glyph at a live card's state row end. */
const CARD_OPEN_W = 11

/** The state row laid out by priority: the state word, then the program face
 *  (mark and model), then the rest of the eyebrow — where the session sits —
 *  then the effort. A card with no program prints the eyebrow as before. */
const stateRow = (glance: Glance, room: number): { readonly text: string; readonly face?: CardFace } => {
  const px = CARD_STATE_PX
  const beside = room - GLANCE_DOT_R * 2 - GLANCE_GAP
  const plain = { text: cutTo(glance.eyebrow, px, beside) }
  if (glance.program === undefined) return plain
  const row = beside - (glance.gone ? 0 : CARD_OPEN_W + CARD_FACE_GAP)
  const wordWidth = sansWidth(glance.word, px)
  const faceRoom = row - wordWidth - CARD_FACE_GAP
  const core = px + CARD_FACE_GAP + sansWidth(glance.model ?? "", px)
  const width = Math.min(core, faceRoom)
  if (width < CARD_FACE_MIN_W) return plain
  const placeRoom = faceRoom - width - CARD_FACE_GAP
  const hasRoomForPlace = placeRoom >= sansWidth(" · ab", px)
  const text = hasRoomForPlace ? cutTo(glance.eyebrow, px, wordWidth + placeRoom) : glance.word
  const effortWidth = glance.effort === undefined ? 0 : CARD_FACE_GAP + sansWidth(glance.effort, px)
  const spare = faceRoom - width - (sansWidth(text, px) - wordWidth)
  const hasEffort = width === core && effortWidth > 0 && spare >= effortWidth
  return { text, face: { width: width + (hasEffort ? effortWidth : 0), effort: hasEffort } }
}

const cardLines = (title: readonly string[], glance: Glance, box: Box): readonly CardLine[] => {
  const room = box.w - CARD_PAD_X * 2
  const lines: CardLine[] = []
  for (const line of title) lines.push({ kind: "title", text: line, px: CARD_TITLE_PX, gap: 0 })
  /* No name line for a gone session whose name was never seen (TDA-14):
     the title above says what the link was; the id is never printed. */
  if (glance.name.length > 0) lines.push({ kind: "name", text: cutTo(glance.name, CARD_NAME_PX, room), px: CARD_NAME_PX, gap: 2 })
  if (glance.subtitle !== undefined) lines.push({ kind: "subtitle", text: cutTo(glance.subtitle, CARD_NAME_PX, room), px: CARD_NAME_PX, gap: 2 })
  const state = stateRow(glance, room)
  lines.push({ kind: "state", text: state.text, px: CARD_STATE_PX, gap: 3, ...(state.face === undefined ? {} : { face: state.face }) })
  if (glance.hand !== undefined) lines.push({ kind: "hand", text: cutTo(glance.hand, CARD_HAND_PX, room), px: CARD_HAND_PX, gap: 4 })
  /* The hand goes first, then subtitle, then the existing name/state
     priority. Full secondary text remains in the accessible title. */
  const height = (held: readonly CardLine[]) => held.reduce((sum, line) => sum + CARD_LINE(line.px) + line.gap, 0)
  const room_ = box.h - CARD_PAD_Y * 2
  let held: CardLine[] = lines
  const drop = (kind: CardLine["kind"]) => {
    const at = held.map((line) => line.kind).lastIndexOf(kind)
    if (at !== -1) held = [...held.slice(0, at), ...held.slice(at + 1)]
  }
  if (height(held) > room_) drop("hand")
  if (height(held) > room_) drop("subtitle")
  /* A gone card keeps the last name seen over the word (page 4). */
  if (height(held) > room_) drop(glance.gone ? "state" : "name")
  // Older saved cards may predate title fitting. Retain their bounded view;
  // a text edit grows the card to keep every authored title line.
  while (height(held) > room_ && held.filter((line) => line.kind === "title").length > 1) drop("title")
  return held
}

/** What runs in the linked session, on its state row: the program face the
 *  app shows a program by anywhere — mark, model, effort — in the width the
 *  row's layout gave it (`stateRow`). */
const CardProgram = ({ glance, face, x, mid, height, px }: { readonly glance: Glance; readonly face: CardFace; readonly x: number; readonly mid: number; readonly height: number; readonly px: number }) => (
  <foreignObject data-card="program" x={x} y={mid - height / 2} width={face.width} height={height} style={{ pointerEvents: "none" }}>
    <div className="flex font-sans text-muted" style={{ fontSize: px, lineHeight: `${height}px` }}>
      <ProgramFace program={glance.program!} label={glance.programLabel} icon={glance.programIcon} model={glance.model} effort={face.effort ? glance.effort : undefined} size={px} className="max-w-full" />
    </div>
  </foreignObject>
)

/** Lucide's external-link, 11px, at the state row's end (gen_links.py). */
const EXTERNAL_PATH = "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"

const LinkedCard = ({
  editing = false,
  shape,
  glance,
  fill,
  open = false,
  onOpen,
}: {
  readonly editing?: boolean
  readonly shape: Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>
  readonly glance: Glance
  readonly fill: string
  /** Its session's pane is open: the accent ring. */
  readonly open?: boolean
  readonly onOpen?: (event: { readonly metaKey?: boolean; readonly ctrlKey?: boolean }) => void
}) => {
  const title = boxTextLines(shape)
  const lines = cardLines(title, glance, { x: shape.x, y: shape.y, w: shape.w, h: shape.h })
  let y = shape.y + CARD_PAD_Y
  const left = shape.x + CARD_PAD_X
  const accessible = `${glance.gone ? glance.beneath : `Open ${glance.name}`}${glance.subtitle === undefined ? "" : ` — ${glance.subtitle}`}`
  return (
    <g
      data-glance={shape.id}
      data-tone={glance.tone}
      data-open={open ? "" : undefined}
      data-gone={glance.gone ? "" : undefined}
      className={`${glance.gone ? "opacity-55" : "cursor-pointer"}`}
      role={glance.gone ? undefined : "link"}
      aria-label={glance.gone ? undefined : accessible}
      onClick={glance.gone ? undefined : onOpen}
    >
      <title>{accessible}</title>
      {open ? (
        <rect
          data-card-ring=""
          className="fill-none stroke-accent-wash stroke-[3]"
          x={shape.x - 1.5}
          y={shape.y - 1.5}
          width={shape.w + 3}
          height={shape.h + 3}
          rx={9.5}
        />
      ) : null}
      <rect className="fill-transparent stroke-none" x={shape.x} y={shape.y} width={shape.w} height={shape.h} />
      {lines.map((line, index) => {
        const height = CARD_LINE(line.px)
        y += line.gap
        const mid = y + height / 2
        y += height
        if (editing && line.kind === "title") return null
        if (line.kind === "state") {
          return (
            <g key={index} data-card={line.kind}>
              <GlanceDot tone={glance.tone} x={left + GLANCE_DOT_R} y={mid} stroke="stroke-[1.5]" />
              <text x={left + GLANCE_DOT_R * 2 + GLANCE_GAP} y={mid} dominantBaseline="middle" className="fill-muted font-sans stroke-none" style={{ fontSize: line.px }}>
                {line.text}
              </text>
              {line.face === undefined ? null : <CardProgram glance={glance} face={line.face} x={left + GLANCE_DOT_R * 2 + GLANCE_GAP + sansWidth(line.text, line.px) + CARD_FACE_GAP} mid={mid} height={height} px={line.px} />}
              {/* A gone card is no door — its click only selects — so it
                  wears no open glyph (ledger 185 a). */}
              {glance.gone ? null : (
                <path
                  data-card-open=""
                  d={EXTERNAL_PATH}
                  className="fill-none stroke-faint stroke-[1.75]"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  transform={`translate(${shape.x + shape.w - CARD_PAD_X - 11} ${mid - 5.5}) scale(${11 / 24})`}
                />
              )}
            </g>
          )
        }
        const className =
          line.kind === "title"
            ? `${fill} font-sans font-semibold stroke-none`
            : line.kind === "hand" || line.kind === "subtitle"
              ? "fill-muted font-sans stroke-none"
              : `${fill} font-sans font-medium stroke-none`
        return (
          <text key={index} data-card={line.kind} x={left} y={mid} dominantBaseline="middle" className={className} xmlSpace="preserve" style={{ fontSize: line.px, whiteSpace: "pre", tabSize: 4 }}>
            {line.text}
          </text>
        )
      })}
    </g>
  )
}

/** The face of a file card (DK-04): a rounded box on the surface wearing
 *  where it points — the file's own NAME at the head, the lines beside it
 *  when the card has some, and the machine and directories beneath in the
 *  quiet voice.
 *
 *  ONE card for both directions of pointing. An agent that means "this
 *  file" and one that means "these lines" draw the same shape; the range is
 *  a field, not a second kind. It carries no bytes — that is what keeps a
 *  board snapshot a drawing — and it is a card, not a file explorer's tab:
 *  rounded on all four corners, standing on its own.
 *
 *  Sizes from the design tokens (fact 11, meta 11.5). */
const FILE_CARD_NAME_PX = 11
const FILE_CARD_SOURCE_PX = 11.5
const FILE_CARD_HEAD_H = 26

/** What a card is, in one line, for a label and a tooltip. */
export const fileCardTitle = (shape: Extract<BoardShape, { kind: "file" }>): string =>
  shape.range === undefined ? shape.source.path : `${shape.source.path}:${shape.range.from}–${shape.range.to}`

export const fileCardName = (shape: Extract<BoardShape, { kind: "file" }>): string =>
  shape.source.path.slice(shape.source.path.lastIndexOf("/") + 1)

/** The lines the card points at, or `null` for a card that names the whole
 *  file. Never trimmed: they are half of what a ranged card says. */
const fileCardLines = (shape: Extract<BoardShape, { kind: "file" }>): string | null =>
  shape.range === undefined
    ? null
    : shape.range.from === shape.range.to
      ? `line ${shape.range.from}`
      : `lines ${shape.range.from}–${shape.range.to}`

/** Where a card came from, for the quiet line under its name: the machine,
 *  the root, and the directories above the file.
 *
 *  This is also what tells two cards of the same name apart, and it always
 *  can: two cards clash only when their basenames match and their sources
 *  do not, so at least one of the machine, the root and the directory
 *  differs — and all three are here. (An earlier cut compared paths to find
 *  clashes and then said the path again to resolve them; the merged card
 *  says where it came from as a matter of course, which settles it.) */
export const fileCardWhere = (shape: Extract<BoardShape, { kind: "file" }>): string => {
  const slash = shape.source.path.lastIndexOf("/")
  const directory = slash === -1 ? "" : shape.source.path.slice(0, slash)
  return `${shape.source.machine} · ${directory === "" ? shape.source.root : `${shape.source.root}/${directory}`}`
}

/** A title too long for its card keeps its tail: the file's name is what
 *  the reader needs; the directories above it go first. */
const tailTo = (text: string, px: number, room: number): string => {
  const budget = Math.max(1, Math.floor(room / (px * 0.6)))
  return text.length <= budget ? text : `…${text.slice(text.length - budget + 1)}`
}

/** Whether the desk could open what a card names (DK-12). `"here"` is the
 *  answer for every card nobody has tried, so the ordinary card is drawn
 *  exactly as it always was and no board makes a read of its own. */
export type CardReach = "here" | "away" | "gone"

/** What an unreachable card says where the source line would go. It names
 *  the reason first and keeps the source after it, because which checkout a
 *  card meant is still the useful half. */
const REACH_WORD: Readonly<Record<Exclude<CardReach, "here">, string>> = {
  away: "not on this machine",
  gone: "not on disk",
}

const FileCard = ({
  shape,
  fill,
  reach = "here",
}: {
  readonly shape: Extract<BoardShape, { kind: "file" }>
  readonly fill: string
  readonly reach?: CardReach
}) => {
  const room = shape.w - CARD_PAD_X * 2
  const lines = fileCardLines(shape)
  /* The lines are never trimmed; the name gives way first, and only after
     the room the lines need. */
  const name = tailTo(fileCardName(shape), FILE_CARD_NAME_PX, Math.max(0, room - (lines === null ? 0 : (lines.length + 2) * FILE_CARD_NAME_PX * 0.6)))
  const where = fileCardWhere(shape)
  const source = cutTo(reach === "here" ? where : `${REACH_WORD[reach]} · ${where}`, FILE_CARD_SOURCE_PX * 0.9, room)
  const left = shape.x + CARD_PAD_X
  /* The head row holds the name and the lines; the body beneath holds the
     source line when the card is tall enough for one. */
  const head = Math.min(FILE_CARD_HEAD_H, shape.h)
  const body = shape.h - head
  return (
    <g data-file-card={shape.id} {...(reach === "here" ? {} : { "data-file-card-reach": reach })}>
      {/* The whole identity, for a card too small to print it: two cards of
          one name always differ somewhere in here. */}
      <title>
        {`${shape.source.machine} · ${shape.source.root}/${fileCardTitle(shape)}`}
        {reach === "here" ? "" : ` — ${REACH_WORD[reach]}`}
      </title>
      {/* Unreachable, the card is drawn as an outline rather than a solid:
          it still names its file and lines, it just stops looking like
          something that opens. A dash reads as "not filled in" under either
          appearance, where a colour would have to mean something. */}
      <rect
        className={reach === "here" ? "fill-surface" : "fill-surface/40 stroke-line stroke-1"}
        {...(reach === "here" ? {} : { strokeDasharray: "5 4" })}
        x={shape.x}
        y={shape.y}
        width={shape.w}
        height={shape.h}
        rx={8}
      />
      <text
        data-file-card-name=""
        x={left}
        y={shape.y + head / 2}
        dominantBaseline="middle"
        className={`${reach === "here" ? fill : "fill-muted"} font-mono stroke-none pointer-events-none`}
        style={{ fontSize: FILE_CARD_NAME_PX }}
      >
        {name}
      </text>
      {lines === null ? null : (
        <text
          data-file-card-lines=""
          x={shape.x + shape.w - CARD_PAD_X}
          y={shape.y + head / 2}
          textAnchor="end"
          dominantBaseline="middle"
          className="fill-muted font-sans stroke-none pointer-events-none"
          style={{ fontSize: FILE_CARD_NAME_PX }}
        >
          {lines}
        </text>
      )}
      {body >= CARD_LINE(FILE_CARD_SOURCE_PX) ? (
        <>
          <line x1={shape.x} y1={shape.y + head} x2={shape.x + shape.w} y2={shape.y + head} className="stroke-line stroke-1" />
          <text
            data-file-card-where=""
            x={left}
            y={shape.y + head + Math.min(body / 2, CARD_PAD_Y + CARD_LINE(FILE_CARD_SOURCE_PX) / 2)}
            dominantBaseline="middle"
            className="fill-muted font-sans stroke-none pointer-events-none"
            style={{ fontSize: FILE_CARD_SOURCE_PX }}
          >
            {source}
          </text>
        </>
      ) : null}
    </g>
  )
}

/** The halo a selected shape wears over its own colour: its extent,
 *  4 screen px out, rounded, in the selection's colour; the agent's is
 *  dashed, in the presence's (h4 presence). */
const SelectionRing = ({ box, pad, presence }: { readonly box: Box; readonly pad: number; readonly presence: boolean }) => (
  <rect
    data-ring=""
    className={presence ? "fill-none stroke-board-presence stroke-[1.5]" : "fill-none stroke-board-selection stroke-[1.5]"}
    x={box.x - pad}
    y={box.y - pad}
    width={box.w + pad * 2}
    height={box.h + pad * 2}
    rx={pad * 2}
    {...(presence ? { strokeDasharray: "4 4" } : {})}
  />
)

/** What a card's face carries when there is somewhere to open it: the same
 *  words a linked card wears — a link role and its own name. The press that
 *  opens it is the sheet's (a still release, in `onPointerUp`), not a click
 *  on the face: the sheet holds the pointer from the press, and the
 *  browser's click would land on the sheet. */
const cardOpening = (openable: boolean, label: string) =>
  openable ? { role: "link", "aria-label": label } : {}

/** A card can only be placed where there is geometry to place it in: a
 *  canvas that has not laid out yet has no camera, and a shape written from
 *  it would carry NaN coordinates the daemon would refuse. Nothing is
 *  placed rather than something nonsensical. */
const placeable = (at: { x: number; y: number }): boolean => Number.isFinite(at.x) && Number.isFinite(at.y)

/** The shape a carried card becomes, wherever it lands. One kind either
 *  way: the range and the revision it was read at ride along when the desk
 *  picked up lines rather than a whole file. */
const shapeOfCard = (card: CarriedCard, at: { x: number; y: number }, box: { w: number; h: number }): BoardShape => ({
  id: newShapeId(),
  kind: "file",
  ...at,
  ...box,
  source: card.source,
  ...(card.range === undefined ? {} : { range: card.range }),
  ...(card.revision === undefined ? {} : { revision: card.revision }),
})

/** The shapes the sheet paints, and the same by id: one pair per painted
 *  board, so a Shape is handed the same props until the board changes and
 *  an arrow's label is placed against the revision's own array. */
type Painted = { readonly shapes: readonly BoardShape[]; readonly byId: ReadonlyMap<string, BoardShape> }

const paintedOf = (shapes: readonly BoardShape[]): Painted => ({ shapes, byId: new Map(shapes.map((shape) => [shape.id, shape])) })

const NO_SHAPES: readonly BoardShape[] = []

/** One shape's element. Memoised (BD-05): a pointermove re-renders the
 *  gesture's own preview and the shapes whose props changed; every other
 *  shape keeps its element untouched, so the canvas hands it props that
 *  stand still while the board does — the painted pair, one glance object
 *  per session state, one opener, one set of page hooks. */
const Shape = memo(({
  html,
  editing = false,
  shape,
  painted,
  selected,
  presence = false,
  glance,
  open = false,
  onOpenLinked,
  openable = false,
  reach = "here",
  preview = false,
  erasing = false,
  scale = 1,
  pointer = "cursor-pointer",
  onPainted,
  diagram,
}: {
  /** An HTML page's hooks — absent on a preview, which is never pressed. */
  readonly html?: HtmlShapeHooks
  readonly editing?: boolean
  readonly shape: BoardShape
  /** The board this shape stands on: an arrow finds its ends and places its label by it. */
  readonly painted: Painted
  /** The canvas's diagram surface (BD-53). */
  readonly diagram?: DiagramSurface
  readonly selected: boolean
  /** The selection is the agent's: the outline is its, not the accent. */
  readonly presence?: boolean
  /** The linked session's glance, resolved by the canvas. */
  readonly glance?: Glance
  /** The linked session's pane is open: the card wears the accent ring. */
  readonly open?: boolean
  /** Opens the linked session — beside, or as a tab with ⌘. */
  readonly onOpenLinked?: (shape: BoardShape, how: SessionOpening) => void
  /** A card with somewhere to open into (DK-04) wears the link role and its
   *  name; the still press that opens it is the sheet's own. */
  readonly openable?: boolean
  /** Whether the desk could open what a file card names (DK-12). */
  readonly reach?: CardReach
  /** A gesture's own drawing: painted, never pressed. */
  readonly preview?: boolean
  /** Under the eraser: dimmed until the up takes it. */
  readonly erasing?: boolean
  /** The camera's zoom — for the selection ring's pad, which keeps its
   *  screen size. Only a selected shape is handed it, so a zoom leaves
   *  the rest of the board's elements alone. */
  readonly scale?: number
  /** The cursor the tool gives a shape. */
  readonly pointer?: string
  /** Test seam: told each time this shape's element is painted (BD-05). */
  readonly onPainted?: (id: string) => void
}) => {
  useLayoutEffect(() => {
    onPainted?.(shape.id)
  })
  const { byId } = painted
  const onOpen = onOpenLinked === undefined ? undefined : (event: { readonly metaKey?: boolean; readonly ctrlKey?: boolean }) => onOpenLinked(shape, linkOpeningOf(event))
  const color = colorOf(shape)
  const stroke = STROKE_OF[color]
  const fill = FILL_OF[color]
  const common = {
    ...(preview ? { "data-preview": shape.kind } : { "data-shape": shape.id }),
    "data-kind": shape.kind,
    "data-color": color,
    ...(selected ? { "data-selected": presence ? "agent" : "true" } : {}),
    className: `${stroke} stroke-[1.5] fill-none ${preview ? "pointer-events-none" : pointer}${erasing ? " opacity-35" : ""}${
      shape.kind === "path" ? " [pointer-events:stroke]" : ""
    }`,
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
    ...(preview ? { strokeDasharray: "4 3" } : {}),
  }
  const pad = 4 / scale
  const ring = selected && shape.kind !== "rect" && shape.kind !== "ellipse" && shape.kind !== "diamond" && shape.kind !== "file" && shape.kind !== "mermaid"
  const extent = ring ? boundsOf([shape]) : undefined
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond": {
      const cx = shape.x + shape.w / 2
      const cy = shape.y + shape.h / 2
      const label = boxTextLines(shape)
      /* Boxes stand on the surface, over the grid (drawn: background surface);
         a linked card is rounder (8) than a plain box (6). */
      const box = glance === undefined ? "fill-surface" : "fill-surface"
      return (
        <g {...common}>
          {shape.kind === "rect" ? (
            <rect className={box} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={glance === undefined ? 6 : 8} />
          ) : shape.kind === "ellipse" ? (
            <ellipse className={box} cx={cx} cy={cy} rx={shape.w / 2} ry={shape.h / 2} />
          ) : (
            <polygon
              className={box}
              points={`${cx},${shape.y} ${shape.x + shape.w},${cy} ${cx},${shape.y + shape.h} ${shape.x},${cy}`}
            />
          )}
          {selected ? <SelectionRing box={{ x: shape.x, y: shape.y, w: shape.w, h: shape.h }} pad={pad} presence={presence} /> : null}
          {glance === undefined ? (
            <Label x={cx} y={cy} lines={editing ? [] : label} fill={fill} />
          ) : (
            <LinkedCard editing={editing} shape={shape} glance={glance} fill={fill} open={open} {...(onOpen === undefined ? {} : { onOpen })} />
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
            lines={editing ? [] : lines}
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
              {...(onOpen === undefined ? {} : { onOpen: () => onOpen({}) })}
            />
          )}
        </g>
      )
    }
    case "arrow":
    case "line": {
      const route = arrowRoute(shape, byId)
      if (route === undefined) return null
      const mid = routeMidpoint(route)
      const label = boardArrowLabel(shape, mid, painted.shapes)
      /* The heads and the shaft from the one drawer the agent's image
         draws from (BD-58): the shaft stops at a closed head's base, and a
         dashed stroke dashes the shaft alone. */
      const drawing = boardLineDrawing(shape, route)
      const { shaft } = drawing
      const dash = drawing.dash === undefined ? {} : { strokeDasharray: drawing.dash.join(" ") }
      return (
        <g {...common}>
          {extent === undefined ? null : <SelectionRing box={extent} pad={pad} presence={presence} />}
          {shaft.length < 2 ? null : shaft.length > 2 ? (
            <polyline
              className="fill-none"
              points={shaft.map((point) => `${point.x},${point.y}`).join(" ")}
              {...dash}
            />
          ) : (
            <line
              x1={shaft[0]!.x}
              y1={shaft[0]!.y}
              x2={shaft[1]!.x}
              y2={shaft[1]!.y}
              {...dash}
            />
          )}
          <LineHeads id={shape.id} drawing={drawing} fill={fill} />
          {!shape.text || label.leader === undefined ? null : <line x1={label.leader.from.x} y1={label.leader.from.y} x2={label.leader.to.x} y2={label.leader.to.y} className="stroke-board-muted stroke-[0.75]" strokeDasharray="2 3" />}
          <Label x={label.x} y={label.y} lines={!editing && shape.text ? label.lines : []} fill={fill} halo />
          {glance === undefined ? null : (
            <GlanceMark
              shapeId={shape.id}
              glance={glance}
              text={glance.beneath}
              x={mid.x}
              y={mid.y + LABEL_LINE_PX / 2}
              anchor="middle"
              {...(onOpen === undefined ? {} : { onOpen: () => onOpen({}) })}
            />
          )}
        </g>
      )
    }
    case "html":
      /* The page is read like a page (D4): its document takes the pointer
         and the wheel, scrolls itself, and hands every press back to the
         sheet as the box's own — so the box is selected and moved from
         anywhere on it. A preview's page is inert. */
      return <g {...common}>
        <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} className="fill-surface" />
        <foreignObject x={shape.x} y={shape.y} width={shape.w} height={shape.h} style={{ pointerEvents: html === undefined ? "none" : "auto" }}>
          <HtmlShape html={shape.html} title={shape.id} {...(html ?? { picking: false })} />
        </foreignObject>
        {selected ? <SelectionRing box={shape} pad={pad} presence={presence} /> : null}
      </g>
    case "file":
      /* A card wears the selection's halo like a box does, dashed when the
         hand is the agent's (h4 presence). It opens what it names, the way
         a linked card opens its session. */
      return (
        <g
          {...common}
          {...cardOpening(
            openable,
            reach === "here" ? `Open ${fileCardTitle(shape)}` : `${fileCardTitle(shape)} — ${REACH_WORD[reach]}`,
          )}
        >
          <FileCard shape={shape} fill={fill} reach={reach} />
          {selected ? <SelectionRing box={{ x: shape.x, y: shape.y, w: shape.w, h: shape.h }} pad={pad} presence={presence} /> : null}
        </g>
      )
    case "mermaid":
      /* A diagram wears the selection's halo like a box does — dashed when
         the hand is the agent's — and draws
         Mermaid's drawing inside from the canvas's cache (BD-53). Without a
         surface (a preview drawn with none) it is its box alone. */
      return (
        <g {...common}>
          {diagram === undefined ? (
            <rect className="fill-surface" x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={6} />
          ) : (
            <MermaidFace shape={shape} surface={diagram} />
          )}
          {selected ? <SelectionRing box={{ x: shape.x, y: shape.y, w: shape.w, h: shape.h }} pad={pad} presence={presence} /> : null}
          {glance === undefined ? null : (
            <GlanceMark
              shapeId={shape.id}
              glance={glance}
              text={glance.beneath}
              x={shape.x + shape.w / 2}
              y={shape.y + shape.h + LABEL_LINE_PX}
              anchor="middle"
              {...(onOpen === undefined ? {} : { onOpen: () => onOpen({}) })}
            />
          )}
        </g>
      )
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
              {...(onOpen === undefined ? {} : { onOpen: () => onOpen({}) })}
            />
          )}
        </g>
      )
    }
  }
})

/** The same object for an id while its fields are the same: a memoised
 *  Shape is handed one glance until the session it glances at changes,
 *  rather than a fresh copy each render. */
const useSameById = <T extends object>() => {
  const held = useRef(new Map<string, T>())
  const same = (id: string, next: T | undefined): T | undefined => {
    if (next === undefined) {
      held.current.delete(id)
      return undefined
    }
    const standing = held.current.get(id)
    if (standing !== undefined && sameFields(standing, next)) return standing
    held.current.set(id, next)
    return next
  }
  return { same, held }
}

const sameFields = (a: object, b: object): boolean => {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => (a as Record<string, unknown>)[key] === (b as Record<string, unknown>)[key])
}

/* ————— the chrome ————— */

/** The phone's three tools (slice 5 draws its own strip). */
/** The phone's strip (page 3 M5): select · hand · smart · rect · arrow ·
 *  pencil · comment, the rest behind its ⋯ (kit PHONE_STRIP_MORE). */
export const PHONE_TOOLS: readonly Tool[] = ["select", "hand", "smart", "rect", "arrow", "path", "comment"]

/** What the editor is over: a shape's text, a text being placed, or a tab. */
type Editor =
  | { kind: "shape"; id: string; value: string }
  | { kind: "place"; id: string; at: BoardPoint; value: string }
  | { kind: "tab"; board: string; value: string }
  /** A diagram's source (BD-53): `value` is what the textarea holds,
   *  `shown` the draft the shape draws once the typing settles, and
   *  `refusal` why the last commit could not go. */
  | { kind: "diagram"; id: string; value: string; shown: string; refusal?: string }

/** How long a diagram draft rests before the shape redraws it. */
export const DIAGRAM_DRAFT_MS = 300

/** The clock and the timer the canvas's diagrams and its focus mark use —
 *  injected, so a test drives the draft's rest, the double-tap and the
 *  mark's moment by hand. */
export type DiagramTimers = {
  readonly now: () => number
  readonly schedule: (fn: () => void, ms: number) => () => void
}
const REAL_TIMERS: DiagramTimers = {
  now: () => (typeof performance === "undefined" ? Date.now() : performance.now()),
  schedule: (fn, ms) => {
    const timer = setTimeout(fn, ms)
    return () => clearTimeout(timer)
  },
}

/** How long a focused shape wears its mark. */
export const FOCUS_MARK_MS = 1600
/** The frames a focus glides over to its shape, where motion is welcome. */
export const FOCUS_GLIDE_FRAMES = 12

const screenPrefersReducedMotion = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches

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
  comment: "cursor-crosshair",
}

/** What the sheet is doing about a comment: writing a new one on a
 *  target, or looking at one the board holds. A new target carries the
 *  shape's box as this sheet painted it — the geometry `at` was measured
 *  against, which may be a move still in flight — so the daemon keeps the
 *  point's place on the shape as committed. The board the composer opened
 *  on rides with it: its words go out to that board even when they go out
 *  as the composer leaves a board that has since changed under it. */
type Composer =
  | { readonly kind: "new"; readonly target: BoardCommentTarget; readonly board: string }
  | { readonly kind: "open"; readonly id: string; readonly board: string }

/** Paths, cards, HTML pages and Mermaid diagrams have separate content
 *  surfaces; the plain text editor serves the remaining shapes. */
const hasOwnWords = (shape: BoardShape): shape is Exclude<BoardShape, { kind: "path" | "file" | "html" | "mermaid" }> =>
  shape.kind !== "path" && shape.kind !== "file" && shape.kind !== "html" && shape.kind !== "mermaid"

/** The source editor with its own line under the textarea: where the
 *  draft as drawn is broken, read from the same cache entry the shape
 *  draws, the moment it lands. */
function DiagramSourceEditor({
  surface,
  draft,
  ...editor
}: Omit<ComponentProps<typeof MermaidEditor>, "error"> & { readonly surface: DiagramSurface; readonly draft: string }) {
  /* The editor is open on it: the draft is in view and the hand is on the keys. */
  const { entry } = useDiagram({ ...surface, settled: true, onScreen: true }, draft)
  const error = entry.state === "broken" ? diagramErrorLine(entry.error) : undefined
  return <MermaidEditor {...editor} {...(error === undefined ? {} : { error })} />
}

/** The first word of a name, the way a hand signs: "pi", "rank". */
const shortName = (name: string): string => name.split(/[\s—·]+/)[0] ?? name

/** A corner's resize cursor. */
const cornerCursor = (corner: Corner): string => (corner === "ne" || corner === "sw" ? "cursor-nesw-resize" : "cursor-nwse-resize")

/** A corner's entire 24/44 px target stands outward from its box. The four
 * quadrants cannot overlap, however small the box is, and none covers its
 * body. Waypoints have no box corner and keep a centred target. */
const zoneOf = (at: BoardPoint, half: number, corner?: Corner): Box => {
  const side = half * 2
  if (corner === undefined) return { x: at.x - half, y: at.y - half, w: side, h: side }
  return {
    x: corner.endsWith("w") ? at.x - side : at.x,
    y: corner.startsWith("n") ? at.y - side : at.y,
    w: side,
    h: side,
  }
}

/** The handles a press landed on. */
type HandlesPressed = Pick<Press, "handle" | "group" | "waypoint" | "endpoint">

/** The bind target's halo (BD-08): 2 screen px wide, in the selection's
 *  colour, with a 3 px gap outside the shape's outline, so it reads on a
 *  filled box. A stroke target follows its route; text follows its extent. */
const BIND_HALO_PX = 2
const BIND_GAP_PX = 3
const BindTarget = ({ shape, extent, route, label, scale }: { readonly shape: BoardShape; readonly extent: Box | undefined; readonly route?: readonly BoardPoint[]; readonly label?: Box; readonly scale: number }) => {
  const maskId = `bind-halo-${useId().replaceAll(":", "")}`
  const width = BIND_HALO_PX / scale
  /* The stroke's centre line: the gap, then half the halo. */
  const out = (BIND_GAP_PX + BIND_HALO_PX / 2) / scale
  const common = {
    "data-bind-target": shape.id,
    className: "pointer-events-none fill-none stroke-board-selection",
    strokeWidth: width,
  }
  if (shape.kind === "arrow" || shape.kind === "line" || shape.kind === "path") {
    const halo = strokeHaloOf(shape, route, scale)
    if (halo === undefined) return null
    return (
      <>
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse" x={halo.mask.x} y={halo.mask.y} width={halo.mask.w} height={halo.mask.h}>
            <rect x={halo.mask.x} y={halo.mask.y} width={halo.mask.w} height={halo.mask.h} fill="white" />
            {halo.parts.map((points, index) => (
              <polyline key={index} points={points} fill="none" stroke="black" strokeWidth={halo.cutWidth} strokeLinecap="round" strokeLinejoin="round" />
            ))}
          </mask>
        </defs>
        <g data-bind-target={shape.id} className="pointer-events-none fill-none stroke-board-selection">
          <g mask={`url(#${maskId})`}>
            {halo.parts.map((points, index) => (
              <polyline key={index} points={points} strokeWidth={halo.ringWidth} strokeLinecap="round" strokeLinejoin="round" />
            ))}
          </g>
          {label === undefined ? null : <rect x={label.x - out} y={label.y - out} width={label.w + 2 * out} height={label.h + 2 * out} strokeWidth={width} rx={out} />}
        </g>
      </>
    )
  }
  if (shape.kind === "ellipse") {
    return <ellipse {...common} cx={shape.x + shape.w / 2} cy={shape.y + shape.h / 2} rx={shape.w / 2 + out} ry={shape.h / 2 + out} />
  }
  if (shape.kind === "diamond") {
    /* Each facet moved `out` along its normal: the half-diagonals grow by
       the same factor. */
    const a = shape.w / 2
    const b = shape.h / 2
    const grow = a > 0 && b > 0 ? 1 + out * Math.hypot(1 / a, 1 / b) : 1
    const cx = shape.x + a
    const cy = shape.y + b
    return <polygon {...common} points={`${cx},${cy - b * grow} ${cx + a * grow},${cy} ${cx},${cy + b * grow} ${cx - a * grow},${cy}`} />
  }
  const box = isResizable(shape) || shape.kind === "file" ? { x: shape.x, y: shape.y, w: shape.w, h: shape.h } : extent
  if (box === undefined) return null
  /* Round where the shape is: a box's corner (a card's is rounder). */
  const radius = shape.kind === "file" ? 8 : shape.kind === "rect" ? 6 : 0
  return <rect {...common} x={box.x - out} y={box.y - out} width={box.w + out * 2} height={box.h + out * 2} rx={radius + out} />
}

/** A handle's invisible zone (BD-10): a transparent rect around the
 *  visible square, wider than it, carrying the same name, so the
 *  browser's hit test gives a press near the handle to the handle. The
 *  zones are drawn beneath the shapes and the squares above them. */
function HandleZone({
  box,
  className,
  attributes,
}: {
  readonly box: Box
  readonly className: string
  readonly attributes: Readonly<Record<string, string | number>>
}) {
  return (
    <rect
      {...attributes}
      data-hit=""
      className={`fill-transparent stroke-none ${className}`}
      x={box.x}
      y={box.y}
      width={box.w}
      height={box.h}
    />
  )
}

export function BoardCanvas({
  client,
  session,
  address: addressed,
  resolveSession,
  stations = [],
  onOpenSession,
  onDelegate,
  openSessionIds = NO_SESSIONS,
  agentHand,
  active = true,
  keys = true,
  initialCamera,
  onDropped,
  onOpenCard,
  reachOf,
  place,
  focus,
  opening = "whole",
  prefersReducedMotion = screenPrefersReducedMotion,
  companion,
  toolStripBottom,
  onCarryOut,
  initialBoardId,
  viewer,
  chips = true,
  onOwnFace,
  presenceTimers,
  onShapePainted,
  onRetainedShapeCaches,
  probe,
  probeFrames,
  liveFrames = animationFrame,
  routeArrow = routeArrowAmong,
  diagrams = mermaidRenderer,
  diagramTimers = REAL_TIMERS,
}: {
  readonly client: TendClientPort
  /** Test seam: the animation frames a live drag's routes wait on (BD-06). */
  readonly liveFrames?: FrameRequest
  /** Test seam: routes one arrow among the shapes — `routeArrow`, counted
   *  by a test to show a drag re-routes only what it moved, once a frame. */
  readonly routeArrow?: ArrowRouter
  /** Test seam: told each shape the sheet paints, by id, each time its
   *  element is painted — a drag is shown to paint only what moved (BD-05). */
  readonly onShapePainted?: (id: string) => void
  /** Test seam: resources retained for currently painted shape IDs. */
  readonly onRetainedShapeCaches?: (sizes: { readonly glances: number; readonly htmlHooks: number }) => void
  /** The Pencil probe (BD-42): `"pen"` lays the probe's summary over the
   *  sheet's corner. Absent, the page's own `?probe=pen` decides, and
   *  without it the board is as it is. */
  readonly probe?: ProbeMode
  /** Test seam: the probe's animation frames, played by hand. */
  readonly probeFrames?: ProbeFrames
  /** Mermaid renderer, loaded lazily by default. */
  readonly diagrams?: DiagramRenderer
  /** The draft debounce and double-tap clock. */
  readonly diagramTimers?: DiagramTimers
  /** Delegate… from a box (h4/h5): the intake with the box's words. */
  readonly onDelegate?: (shape: BoardShape, boardId: string) => void
  /** Sessions open in a pane right now: their cards wear the accent ring. */
  readonly openSessionIds?: ReadonlySet<string>
  /** The agent's hand line, for the presence label's 'what'. */
  readonly agentHand?: string
  /** Whether this sheet's pane is the focused one: only then do the keys
   *  reach it (two sheets may stand side by side, h10). */
  readonly active?: boolean
  /** A hardware keyboard is present: the strip prints its letters (h4). */
  readonly keys?: boolean
  /** The harness pins the camera (the drawings are at 1:1). */
  readonly initialCamera?: Camera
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
  /** The boards island carried to the app window's edge (h4 detach): the
   *  sheet goes to a window of its own under the cursor. Absent where the
   *  shell has no windows to give (a browser tab, a detached window). */
  readonly onCarryOut?: (
    screen: { readonly x: number; readonly y: number },
    boardId: string,
  ) => void
  /** The staged conversation; its `conversation.boards` is the drawing.
   *  Absent when the canvas is addressed to a station's board instead. */
  readonly session?: TendBoardSession
  /** Whose boards these are when not the session's: a station's own
   *  (`{ station }`, read from `stations`), or a session named by id. Absent
   *  is the session prop's. */
  readonly address?: BoardAddress
  /** A linked shape's session, live from the snapshot — undefined when it
   *  has left the board. */
  readonly resolveSession?: (id: string) => TendBoardSession | undefined
  /** The snapshot's stations: what the link picker offers, and where the
   *  canvas learns the names it prints for sessions that later leave. */
  readonly stations?: readonly TendBoardStation[]
  /** Opens a linked session — beside the sheet's pane, or as a tab with ⌘
   *  (page 4 A). */
  readonly onOpenSession?: (id: string, how: SessionOpening) => void
  /** Test seam: a board was dropped by the hand. */
  readonly onDropped?: (board: string) => void
  /** A card asked for by a verb rather than a drag (DK-04): applied once
   *  per nonce, placed where the eye already is. */
  readonly place?: { readonly card: CarriedCard; readonly nonce: number }
  /** A shape to frame and mark for a moment, applied once per nonce; one
   *  the board does not hold is nothing. */
  readonly focus?: BoardFocus
  /** What a board seen for the first time opens on: the whole drawing, or
   *  its width — a desk's narrow pane, scrolled only down. */
  readonly opening?: "whole" | "width"
  /** Whether the screen asks for less motion: a focus jumps rather than
   *  glides. */
  readonly prefersReducedMotion?: () => boolean
  /** A card was pressed (DK-04): the host opens what it names. Absent, a
   *  card is an ordinary shape — selected and moved, opening nothing. */
  /** Whether the desk could open what a file card names, asked per card
   *  (DK-12). The board holds no opinion about files: it draws the answer
   *  and never works it out. Absent draws every card as reachable, which is
   *  what a board with no desk behind it should do. */
  readonly reachOf?: (source: { readonly machine: string; readonly root: string; readonly path: string }) => CardReach
  readonly onOpenCard?: (card: {
    readonly machine: string
    readonly root: string
    readonly path: string
    readonly range?: { readonly from: number; readonly to: number }
  }) => void
  /** The whiteboard on a tablet or a phone: a touch palette, a pinch. */
  /** Layout-owned clearance beneath the tool strip. */
  readonly toolStripBottom?: number
  readonly companion?: BoardCompanion
}) {
  /* The holder: a conversation's boards, or a station's. Both read from the
     same snapshot; the patch carries the matching owner. */
  const address: BoardAddress =
    addressed ?? (session === undefined ? { session: "" } : { session: session.id })
  const selector = selectorOf(address)
  const holder =
    "session" in address ? session?.conversation : stations.find((candidate) => candidate.id === address.station)
  const boards: Readonly<Record<string, BoardRecord>> = holder?.boards ?? NO_BOARDS
  /* A board the caller asked for by id that is not drawn yet (a desk's own
     `pr:3075`) stands in the strip and on the sheet, empty, until the first
     stroke creates it. */
  const wanted = initialBoardId !== undefined && boardFrom(boards, initialBoardId) === undefined ? initialBoardId : undefined
  const ids = wanted === undefined ? Object.keys(boards) : [wanted, ...Object.keys(boards)]
  const [chosen, setChosen] = useState<string | undefined>(initialBoardId)
  const activeId = chosen !== undefined && (boardFrom(boards, chosen) !== undefined || chosen === wanted) ? chosen : ids[0]
  /* The comments' chrome: the composer (a new one on its target, or one
     the board holds), the panel's filter, the verb in flight and what the
     daemon last said. Another board is another conversation. */
  const [composer, setComposer] = useState<Composer>()
  const [showResolved, setShowResolved] = useState(false)
  const [commentBusy, setCommentBusy] = useState(false)
  const [commentError, setCommentError] = useState<string>()
  const [sendWord, setSendWord] = useState<string>()
  const [recipientChoice, setRecipientChoice] = useState<string>()
  const [commentList, setCommentList] = useState(false)
  /* The drafts the person unticked in the panel: held back from the next
     send — the way to send fewer at once. A new draft always goes. */
  const [heldBack, setHeldBack] = useState<ReadonlySet<string>>(() => new Set())
  /* Where focus goes back to when the composer closes: the pin it opened
     from, or the sheet — as the kit's menus return to their invoker. */
  const composerOpener = useRef<string | undefined>(undefined)
  const composerStood = useRef(false)
  /* A new comment on a shape, at the board point pressed: the shape's box
     as this sheet paints it rides along, so the daemon keeps the point's
     place on the shape as committed. */
  const startComment = (shape: BoardShape, at: BoardPoint, element?: HtmlElementTarget) => {
    const painted = boxOf(shape)
    composerOpener.current = undefined
    setComposer({
      kind: "new",
      target: { shape: shape.id, ...(element === undefined ? {} : { element }), at, ...(painted === undefined ? {} : { box: painted }) },
      board: activeId ?? "",
    })
  }
  /* A thread's answer written and not sent, by comment: back in the field
     when the thread is opened again, so a press elsewhere never loses it. */
  const unsentAnswers = useRef(new Map<string, string>())
  /* The HTML pages' loaded documents, by shape: where an element stands
     now, for the pins; a tick when one scrolls or loads, so they move. */
  const htmlFrames = useRef(new Map<string, HtmlFrame>())
  const [htmlTick, setHtmlTick] = useState(0)
  const commentBoardKey = JSON.stringify([address, activeId])
  useEffect(() => {
    setComposer(undefined)
    setCommentError(undefined)
    setSendWord(undefined)
    setCommentList(false)
    setHeldBack(new Set())
  }, [commentBoardKey])
  useEffect(() => {
    const standing = composer !== undefined
    if (composerStood.current && !standing) {
      const active = document.activeElement
      if (active === null || active === document.body) {
        const pin = composerOpener.current === undefined ? null : sheet.current?.querySelector<HTMLElement>(`[data-comment-pin="${composerOpener.current}"]`) ?? null
        ;(pin ?? svg.current)?.focus()
      }
      composerOpener.current = undefined
    }
    composerStood.current = standing
  }, [composer])
  const stored = activeId === undefined ? undefined : (boardFrom(boards, activeId) ?? (activeId === wanted ? EMPTY_BOARD : undefined))
  /* Presence is a conversation's: a station board announces no hand yet. */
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
  /* The board opens in Select (BD-04); the last tool is not remembered. */
  const [tool, setTool] = useState<Tool>("select")
  const [color, setColor] = useState<BoardColor>("ink")
  const [gesture, setGesture] = useState<Gesture>(IDLE)
  const [pending, setPending] = useState<readonly PendingPatch[]>([])
  const startsInFlight = useRef(new Map<string, Promise<void>>())
  const pendingAnswers = useRef(new Map<string, Promise<void>>())
  /* The snapshot answers the hand: an entry the board's revision has
     reached falls away, and a board the snapshot no longer holds takes its
     entries with it — so the next stroke on its id starts it again. */
  const lastBoards = useRef(boards)
  useEffect(() => {
    const before = lastBoards.current
    lastBoards.current = boards
    setPending((held) => {
      const kept = held.filter((entry) => {
        const stored = boardFrom(boards, entry.board)
        return stored === undefined ? boardFrom(before, entry.board) === undefined : entry.revision > stored.revision
      })
      return kept.length === held.length ? held : kept
    })
  }, [boards])
  const [panning, setPanning] = useState(false)
  /* The hand's own strokes on each board, with their inverses — renderer
     state, for as long as the session is on stage. */
  const [histories, setHistories] = useState<ReadonlyMap<string, History>>(new Map())
  const history = (activeId === undefined ? undefined : histories.get(activeId)) ?? EMPTY_HISTORY
  const setHistory = (board: string, next: History) =>
    setHistories((held) => new Map(held).set(board, next))
  /* The islands' own state: the colour well, the board pill's ⋯, the zoom
     menu, the link picker. One floats at a time; a press away closes it. */
  const [coloursOpen, setColoursOpen] = useState(false)
  const [boardMenu, setBoardMenu] = useState<{ readonly id: string; readonly at: { readonly x: number; readonly y: number } }>()
  const [zoomMenu, setZoomMenu] = useState(false)
  const [linkPicker, setLinkPicker] = useState(false)
  const floatingRef = useRef<HTMLDivElement | null>(null)
  const insideFloating = useCallback(
    (target: EventTarget | null) => target instanceof Node && (floatingRef.current?.contains(target) ?? false),
    [],
  )
  const closeFloating = useCallback(() => {
    setBoardMenu(undefined)
    setZoomMenu(false)
    setLinkPicker(false)
    setColoursOpen(false)
  }, [])
  useDismiss(boardMenu !== undefined || zoomMenu || linkPicker || coloursOpen, insideFloating, closeFloating)
  /* The boards island under the hand (h4 detach): past the slop it is
     carried; near the app window's edge the 'new window' zone shows; let
     go there, the sheet leaves for a window under the cursor. The drag
     never leaves the app. */
  const [edge, setEdge] = useState<WindowEdge | null>(null)
  const edgeDrag = useRef<{ consumed: boolean }>({ consumed: false })
  const beginEdgeDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || onCarryOut === undefined || activeId === undefined) return
    if ((event.target as Element | null)?.closest?.("input") !== null) return
    const start = { x: event.clientX, y: event.clientY }
    const boardId = activeId
    let carried = false
    const move = (moveEvent: PointerEvent) => {
      if (!carried && Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) < TAB_DRAG_SLOP_PX) return
      carried = true
      setEdge(edgeOf({ x: moveEvent.clientX, y: moveEvent.clientY }, { width: window.innerWidth, height: window.innerHeight }))
    }
    const finish = (upEvent: PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", finish)
      setEdge(null)
      if (!carried) return
      edgeDrag.current.consumed = true
      const at = edgeOf({ x: upEvent.clientX, y: upEvent.clientY }, { width: window.innerWidth, height: window.innerHeight })
      if (at !== null) onCarryOut({ x: window.screenX + upEvent.clientX, y: window.screenY + upEvent.clientY }, boardId)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", finish)
  }
  /* The diagrams (BD-53): one cache for as long as this canvas stands,
     the theme for the appearance on the root, and whether the hand is
     still — a result that lands mid-gesture waits for that. */
  const diagramCache = useRef<DiagramCache | null>(null)
  const diagramsHeld = (diagramCache.current ??= new DiagramCache(diagrams))
  const diagramTheme = useDiagramTheme()
  const lastTap = useRef<Tap | undefined>(undefined)
  const draftTimer = useRef<(() => void) | undefined>(undefined)
  const [editor, setEditorState] = useState<Editor>()
  /* The phone source sheet is measured against the visible viewport. The
     keyboard can resize or scroll it without changing any board props. */
  const [, redrawForVisualViewport] = useState(0)
  useEffect(() => {
    if (companion !== "phone" || editor?.kind !== "diagram" || typeof window === "undefined") return
    const visual = window.visualViewport
    if (visual === undefined || visual === null) return
    const redraw = () => redrawForVisualViewport((revision) => revision + 1)
    visual.addEventListener("resize", redraw)
    visual.addEventListener("scroll", redraw)
    return () => {
      visual.removeEventListener("resize", redraw)
      visual.removeEventListener("scroll", redraw)
    }
  }, [companion, editor?.kind])
  /* The editor as the commit sees it: an Escape empties this before the
     textarea unmounts, so the blur that follows commits nothing. */
  const editorRef = useRef<Editor | undefined>(undefined)
  const textEditor = useRef<HTMLTextAreaElement>(null)
  const setEditor = (next: Editor | undefined) => {
    editorRef.current = next
    setEditorState(next)
  }
  const svg = useRef<SVGSVGElement>(null)
  const [canvasViewport, setCanvasViewport] = useState(FALLBACK_VIEWPORT)
  const sheet = useRef<HTMLDivElement>(null)
  const islandRef = useRef<HTMLDivElement>(null)
  const [islandSize, setIslandSize] = useState(ISLAND_GUESS)
  const islandNatural = useRef(ISLAND_GUESS.width)
  const islandWrapped = useRef(false)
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
  /* What last pressed the sheet: a dblclick the browser makes from two pen
     taps in an ink tool is ink's, never an editor (BD-04). */
  const lastPressType = useRef<string>("mouse")
  /* Handles follow what last pressed the sheet (BD-10). */
  const [handleHand, setHandleHand] = useState<HandleHand>(firstHandleHand)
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
  /* The Pencil probe (BD-42): read from the page once, not on every paint. */
  const probing = useMemo(() => (probe ?? probeFromSearch(window.location.search)) === "pen", [probe])

  /* What the hand sent rides ahead of the snapshot: the board as drawn is
     the stored one with every unanswered patch applied. Answered ones
     (the store's revision caught up) fall away on their own. */
  const [paint] = useState(() => boardPainter())
  /* A live drag's routed arrows, routed at most once a frame (BD-06): a
     geometry the frame could not route is painted by the frame itself. */
  const [, setRouteFrame] = useState(0)
  const [liveRouter] = useState(() =>
    frameRouter({ route: routeArrow, frame: liveFrames, onStale: () => flushSync(() => setRouteFrame((frame) => frame + 1)) }),
  )
  useEffect(() => () => liveRouter.dispose(), [liveRouter])
  const board = paint(stored, pending, activeId)
  const shapes = board?.shapes ?? NO_SHAPES
  const alignmentTargets = useMemo(() => snapTargets(shapes), [shapes])
  const undrafted = useMemo(() => paintedOf(shapes), [shapes])
  const byId = undrafted.byId
  // A draft follows the same fitting and collision layout as the eventual patch.
  // Keep the committed map separate: equality at commit must compare to saved text.
  const draftBoard = useMemo(() => {
    const original = editor?.kind === "shape" ? byId.get(editor.id) : undefined
    const originalText = original !== undefined && "text" in original ? original.text ?? "" : ""
    const originalSource = editor?.kind === "diagram" ? byId.get(editor.id) : undefined
    const draftOp: BoardOp | undefined = editor?.kind === "shape"
      ? editor.value === originalText ? undefined : { op: "set", id: editor.id, fields: { text: editor.value } }
      : editor?.kind === "place"
        ? { op: "add", shape: { id: editor.id, kind: "text", ...editor.at, text: editor.value } }
        : editor?.kind === "diagram"
          ? originalSource?.kind !== "mermaid" || editor.shown === originalSource.source || editor.shown === "" ? undefined : { op: "set", id: editor.id, fields: { source: editor.shown } }
          : undefined
    return draftOp === undefined ? board : applyOpsLocally(board, [draftOp])
  }, [board, byId, editor])
  const painted = useMemo(() => (draftBoard === undefined || draftBoard === board ? undrafted : paintedOf(draftBoard.shapes)), [draftBoard, board, undrafted])
  const paintedShapes = painted.shapes
  const paintedById = painted.byId
  const selection = new Set(board?.selection ?? [])
  const world: PenWorld = { shapes, selection, ends: (line) => arrowEnds(line, byId), reach: reachFor("mouse", camera.scale), slop: slopAt(camera.scale), snap: { targets: alignmentTargets, scale: camera.scale } }
  /** The world as far as a pointer reaches: reach is on screen, so it is
   *  the pointer's at the camera's scale (BD-10). */
  const worldFor = (pointerType: string): PenWorld => ({ ...world, reach: reachFor(pointerOf(pointerType), camera.scale) })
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
  const glide = useRef<(() => void) | undefined>(undefined)
  const stopGlide = () => {
    glide.current?.()
    glide.current = undefined
  }
  const moveCamera = (next: Camera | ((held: Camera) => Camera)) => {
    stopGlide()
    settleCamera(next)
  }
  const settleCamera = (next: Camera | ((held: Camera) => Camera)) => {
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
    const opened = opening === "width" ? widthCamera : fitCamera
    const fitted = initialCamera ?? (drawn ? opened(stored.shapes, viewport()) : { x: 0, y: 0, scale: 1 })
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
    const seen = onBoard === activeId ? board : paint(boardFrom(boards, onBoard), pending, onBoard)
    const legacyDeletion = remembered === "record" && seen !== undefined && deletesLegacyMermaid(seen, ops)
    const historyBeforeDeletion = legacyDeletion ? (histories.get(onBoard) ?? EMPTY_HISTORY) : undefined
    if (legacyDeletion) {
      const removed = seen.shapes.filter((shape) => shape.kind === "mermaid" && ops.some((op) => op.op === "clear" || (op.op === "remove" && op.id === shape.id))).length
      if (!window.confirm(removed === 1
        ? "Delete this older Mermaid block? This clears the board's entire Undo and Redo history; this removal cannot be undone."
        : `Delete ${removed} older Mermaid blocks? This clears the board's entire Undo and Redo history; these removals cannot be undone.`)) return
    }
    setRefusal(undefined)
    touch()
    /* A stroke is recorded against the board as rendered (pending patches
       included) so its inverse is exact; an undo/redo is the history's own
       move and is not recorded again. */
    if (remembered === "record" && onBoard === activeId && seen !== undefined && !legacyDeletion) {
      setHistory(onBoard, record(history, seen, ops))
    }
    const sent = [...ops]
    /* The revision this patch will carry: one past the last one in flight
       on this board, or one past the store's. */
    const standing = boardFrom(boards, onBoard)
    const inFlight = pending.filter((entry) => entry.board === onBoard)
    const revision = Math.max(standing?.revision ?? 0, ...inFlight.map((entry) => entry.revision)) + 1
    const entry: PendingPatch = { board: onBoard, revision, ops: sent }
    setPending((held) => [...held, entry])
    const request = { ...selector, board: onBoard, ops: sent }
    /* The first stroke on a wanted board that is not drawn yet starts it;
       every later patch names a board that exists, or one a stroke of ours
       is starting. An explicit already-held refusal is sent once more as
       a plain stroke — another hand may have started the board since.
       Transport failures and other refusals are not retried. */
    const starting = standing === undefined && inFlight.length === 0
    const unknownBoard = (error: unknown): boolean =>
      error instanceof Error && error.message.includes(`holds no board ${JSON.stringify(onBoard)}`)
    const alreadyBoard = (error: unknown): boolean =>
      error instanceof Error && error.message.includes(`already holds a board ${JSON.stringify(onBoard)}`)
    const trackStart = (answer: Promise<void>): Promise<void> => {
      startsInFlight.current.set(onBoard, answer)
      void answer.then(
        () => { if (startsInFlight.current.get(onBoard) === answer) startsInFlight.current.delete(onBoard) },
        () => { if (startsInFlight.current.get(onBoard) === answer) startsInFlight.current.delete(onBoard) },
      )
      return answer
    }
    let restarted = false
    const patchHeld = async (): Promise<void> => {
      try {
        await client.patchBoard(request)
      } catch (refusal) {
        if (standing !== undefined || !unknownBoard(refusal)) throw refusal
        /* The first create may still be in flight. Its answer decides
           whether this plain patch can be retried on that new board. */
        const first = startsInFlight.current.get(onBoard)
        if (first !== undefined) {
          await first.catch(() => {})
          try {
            await client.patchBoard(request)
            return
          } catch (again) {
            if (!unknownBoard(again)) throw again
          }
        }
        /* Only the daemon's explicit unknown-board refusal authorizes a
           new create. An unrelated absent snapshot cannot tell us this. */
        let created = false
        await trackStart(client.patchBoard({ ...request, create: true })
          .then(() => { created = true })
          .catch((createRefusal: unknown) => alreadyBoard(createRefusal)
            ? client.patchBoard(request).catch(() => { throw createRefusal })
            : Promise.reject(createRefusal)))
        restarted = created
      }
    }
    const send = (): Promise<void> => starting
      ? trackStart(client.patchBoard({ ...request, create: true }).catch((refusal: unknown) =>
          alreadyBoard(refusal)
            ? client.patchBoard(request).catch(() => { throw refusal })
            : Promise.reject(refusal),
        ))
      : patchHeld()
    /* Wanted-board strokes remain in wire order until the daemon shows a
       board. This also keeps a retrying create ahead of later plain ops. */
    const prior = standing === undefined ? pendingAnswers.current.get(onBoard) : undefined
    const answer = prior === undefined ? send() : prior.catch(() => {}).then(send)
    pendingAnswers.current.set(onBoard, answer)
    void answer.then(
      () => { if (pendingAnswers.current.get(onBoard) === answer) pendingAnswers.current.delete(onBoard) },
      () => { if (pendingAnswers.current.get(onBoard) === answer) pendingAnswers.current.delete(onBoard) },
    )
    answer
      .then(() => {
        /* An old opaque block cannot be reconstructed by Undo. Remove only
           entries that existed when its deletion was confirmed. A refused
           deletion leaves them intact, and strokes made while the daemon
           answered keep their own Undo entries. */
        if (historyBeforeDeletion !== undefined) {
          const before = new Set([...historyBeforeDeletion.undo, ...historyBeforeDeletion.redo])
          setHistories((held) => {
            const current = held.get(onBoard)
            if (current === undefined) return held
            return new Map(held).set(onBoard, {
              undo: current.undo.filter((entry) => !before.has(entry)),
              redo: current.redo.filter((entry) => !before.has(entry)),
            })
          })
        }
        if (restarted) {
          /* The old optimistic strokes belonged to the dropped board.
             The retry and any later queued strokes start at revision one. */
          setPending((held) => {
            const from = held.indexOf(entry)
            if (from < 0) return held
            let revision = 0
            return held.filter((candidate, index) => candidate.board !== onBoard || index >= from)
              .map((candidate) => candidate.board === onBoard ? { ...candidate, revision: ++revision } : candidate)
          })
        }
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
  /* A shape the hand adds wears the palette's colour — ink is absence. A
     Mermaid diagram draws its own colours and takes none. */
  const coloured = (ops: readonly BoardOp[]): BoardOp[] =>
    ops.map((op) => (op.op === "add" && color !== "ink" && op.shape.kind !== "mermaid" ? { ...op, shape: { ...op.shape, color } } : op))
  const select = (ids: string[]) => patch([{ op: "select", ids }])
  /* Picking a drawing tool lets the selection go — the island would sit
     over the sheet the hand is about to draw on. Select and hand keep it;
     the eraser works on what is under the pointer, not on the selection. */
  const pickTool = (next: Tool) => {
    setTool(next)
    if (DRAWING_TOOLS.has(next) && selection.size > 0) select([])
    /* N with one shape selected: the composer opens on it — the keyboard's
       way to a comment — and the selection goes, as the island would sit
       over the pin. */
    if (next === "comment" && selection.size > 0) {
      const only = selection.size === 1 ? shapes.find((shape) => selection.has(shape.id)) : undefined
      const box = only === undefined ? undefined : extentOf(world, new Set([only.id]))
      if (only !== undefined && box !== undefined) startComment(only, { x: box.x + box.w, y: box.y })
      select([])
    }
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
  /* One selection at a time across a session's boards: leaving a board
     lets its selection go, so the chip and the prompt name the board on
     the sheet (codex). */
  const switchBoard = (id: string) => {
    if (id !== activeId && activeId !== undefined && selection.size > 0) patch([{ op: "select", ids: [] }], activeId)
    setChosen(id)
  }
  const addBoard = () => {
    setRefusal(undefined)
    const started = startBoard(client, address, nextBoardName(ids.map((id) => boardFrom(boards, id)?.name)))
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
    if (shapes.some((shape) => selection.has(shape.id) && shape.kind === "mermaid")) {
      setRefusal("Older Mermaid blocks cannot be duplicated as editable shapes. Edit their source, or convert them before copying.")
      return
    }
    const made = duplicateOps(shapes, selection)
    patch([...made.ops, { op: "select", ids: made.ids }])
  }
  const groupSelection = () => patch(groupOps(shapes, selection, newGroupId))
  const ungroupSelection = () => patch(ungroupOps(shapes, selection))
  /** One `set` per selected shape: the island's swatches and S·M·L·B. */
  const archiveBoard = (id: string) => {
    if (boardFrom(boards, id) === undefined) return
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

  /* A card carried in from a desk (DK-04): where it would land while the
     drag is over the board, so the footprint shows before the release. The
     board never conjures itself for one — a drop with no board open is
     nothing, which is why this reads `activeId`. */
  const [carried, setCarried] = useState<{ readonly kind: "file" | "range"; readonly at: BoardPoint } | null>(null)
  const cardOfDrag = (event: React.DragEvent): CarriedCard | undefined =>
    event.dataTransfer.types.includes(BOARD_CARD_DRAG_TYPE)
      ? carriedCardOf(event.dataTransfer.getData(BOARD_CARD_DRAG_TYPE))
      : undefined
  /* `dragover` cannot read the data in most browsers — only the types — so
     the footprint is drawn from the type alone and the card itself is read
     at the drop. The kind rides in the type's own suffix for that reason. */
  const carriedKindOf = (event: React.DragEvent): "file" | "range" | undefined => {
    if (!event.dataTransfer.types.includes(BOARD_CARD_DRAG_TYPE)) return undefined
    return event.dataTransfer.types.includes(cardKindType("range")) ? "range" : "file"
  }
  const onDragOver = (event: React.DragEvent) => {
    const kind = carriedKindOf(event)
    if (kind === undefined || activeId === undefined) return
    /* Taking the drag is what says "release to add": without this the
       browser draws the no-entry cursor and the drop never arrives. */
    event.preventDefault()
    event.dataTransfer.dropEffect = "copy"
    const at = toBoard(event)
    const box = CARD_DROP_BOX[kind]
    if (!placeable(at)) return
    /* Only the BOX is known before the release — the card itself is read at
       the drop — so the footprint carries the kind and nothing else. */
    setCarried({ kind, at: { x: at.x - box.w / 2, y: at.y - box.h / 2 } })
  }
  const onDrop = (event: React.DragEvent) => {
    const card = cardOfDrag(event)
    setCarried(null)
    if (card === undefined || activeId === undefined) return
    event.preventDefault()
    const box = CARD_DROP_BOX[cardDropKind(card)]
    const at = toBoard(event)
    const placed = { x: at.x - box.w / 2, y: at.y - box.h / 2 }
    if (!placeable(placed)) return
    patch(coloured([{ op: "add", shape: shapeOfCard(card, placed, box) }]))
  }

  /* A card asked for rather than dragged lands in the middle of what is on
     screen — the drag's drop point, for a hand that had no drop point. */
  const placedNonce = useRef(-1)
  useEffect(() => {
    if (place === undefined || placedNonce.current === place.nonce || activeId === undefined) return
    const room = svg.current?.getBoundingClientRect()
    if (room === undefined) return
    placedNonce.current = place.nonce
    const box = CARD_DROP_BOX[cardDropKind(place.card)]
    const middle = {
      x: (room.width / 2 - camera.x) / camera.scale - box.w / 2,
      y: (room.height / 2 - camera.y) / camera.scale - box.h / 2,
    }
    if (!placeable(middle)) return
    patch(coloured([{ op: "add", shape: shapeOfCard(place.card, middle, box) }]))
    // The request is the host's, applied once by its nonce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place?.nonce, activeId])

  /* A shape the host points at: framed, and marked for a moment. An
     element inside a page waits for the page's document, then is scrolled
     into its box and framed itself. */
  const focusedNonce = useRef(-1)
  const [focusMark, setFocusMark] = useState<{ readonly box: Box; readonly isElement: boolean; readonly nonce: number }>()
  const glideTo = (goal: Camera) => {
    stopGlide()
    if (prefersReducedMotion()) {
      settleCamera(goal)
      return
    }
    const from = (activeId === undefined ? undefined : cameras.current.get(activeId)?.camera) ?? camera
    const between = (a: number, b: number, t: number) => a + (b - a) * t
    let step = 0
    const next = () => {
      step += 1
      const t = 1 - Math.pow(1 - step / FOCUS_GLIDE_FRAMES, 3)
      settleCamera({ x: between(from.x, goal.x, t), y: between(from.y, goal.y, t), scale: between(from.scale, goal.scale, t) })
      glide.current = step < FOCUS_GLIDE_FRAMES ? liveFrames(next) : undefined
    }
    glide.current = liveFrames(next)
  }
  useEffect(() => () => {
    stopGlide()
    setFocusMark(undefined)
  }, [activeId])
  useEffect(() => {
    if (focus === undefined || focusedNonce.current === focus.nonce || activeId === undefined || stored === undefined) return
    const target = shapes.find((shape) => shape.id === focus.shape)
    const page = target?.kind === "html" && focus.element !== undefined ? htmlFrames.current.get(target.id) : undefined
    if (target?.kind === "html" && focus.element !== undefined && page === undefined) return
    focusedNonce.current = focus.nonce
    const box = target === undefined ? undefined : extentOf(world, new Set([target.id]))
    if (target === undefined || box === undefined) return
    if (page !== undefined && focus.element !== undefined) page.reveal(focus.element)
    const found = page === undefined || focus.element === undefined ? undefined : page.locate(focus.element)
    const inside = (value: number, size: number) => Math.min(Math.max(value, 0), size)
    const framed = found === undefined ? box : {
      x: box.x + inside(found.x, box.w),
      y: box.y + inside(found.y, box.h),
      w: inside(found.x + found.w, box.w) - inside(found.x, box.w),
      h: inside(found.y + found.h, box.h) - inside(found.y, box.h),
    }
    glideTo(frameCamera(framed, viewport()))
    setFocusMark({ box: framed, isElement: found !== undefined, nonce: focus.nonce })
    // The request is the host's, applied once by its nonce, once its board
    // (and, for an element, its page) is here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.nonce, activeId, stored, htmlTick])
  const focusMarkNonce = focusMark?.nonce
  useEffect(() => {
    if (focusMarkNonce === undefined) return
    return diagramTimers.schedule(() => setFocusMark(undefined), FOCUS_MARK_MS)
    // The injected timers are fixed for the canvas's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMarkNonce])

  const holdGesture = (next: Gesture) => {
    gestureRef.current = next
    setGesture(next)
  }
  /* A move is painted in the frame that carried it (BD-05): the gesture's
     render is flushed inside the handler. Left to React's own task it
     would run after this frame's animation callbacks and be painted one
     frame late — a pointermove is already one per frame, so nothing is
     batched away by flushing it. */
  const paintGesture = (next: Gesture) => flushSync(() => holdGesture(next))

  /* The keys (h4, sheet-keys.ts): Esc clears the selection — out of an
     editor first — and never leaves the pane; ⌘A / ⌘D / ⌘G / ⌘Z; Delete; the
     arrows nudge; space pans; the bare letters pick tools, only while
     focus is outside an editable field; only the focused pane's sheet
     listens. A key the sheet takes is defaultPrevented so the shell's
     own Esc waits. */
  useEffect(() => {
    if (!active) return
    const updateSnapModifier = (event: KeyboardEvent) => {
      if (event.key !== "Meta" && event.key !== "Control") return
      const next = penResnap(gestureRef.current, world, event.metaKey || event.ctrlKey)
      if (next !== gestureRef.current) paintGesture(next)
    }
    const onKey = (event: KeyboardEvent) => {
      updateSnapModifier(event)
      if (event.defaultPrevented || event.isComposing) return
      const target = event.target
      /* A select is a choice, not a text field: it keeps its letters and
         arrows, but ⌘Z after a pick (the Ends control's heads) undoes the
         pick on the sheet, where focus stays. */
      const editable: SheetFocus =
        target instanceof HTMLElement &&
        target.closest("input, textarea, [contenteditable], [data-ask], .terminal-panel, [data-terminal], [role='dialog'], [role='alertdialog']") !== null
          ? true
          : target instanceof HTMLElement && target.closest("select") !== null
            ? "choice"
            : false
      if (event.key === "Escape" && editorRef.current !== undefined) {
        event.preventDefault()
        cancelDiagram()
        return
      }
      /* A bare letter is its tool's, whatever is selected (BD-03): only
         Enter and a double-click open the editor, and it holds the shape's
         own text. A key that maps to nothing is nothing. */
      const command = sheetCommandOf(event, editable)
      if (command === null || board === undefined) return
      switch (command.kind) {
        case "escape":
          event.preventDefault()
          /* Mid-drag, Esc drops the gesture: its release sends nothing
             (BD-08), and the selection stays. */
          if (gestureRef.current.kind !== "idle" && gestureRef.current.kind !== "pan") holdGesture(penCancel(gestureRef.current))
          else if (linkPicker || boardMenu !== undefined || zoomMenu || coloursOpen) closeFloating()
          else if (selection.size > 0) select([])
          else if (tool !== "select") setTool("select")
          return
        case "select-all":
          event.preventDefault()
          select(shapes.map((shape) => shape.id))
          return
        case "duplicate":
          event.preventDefault()
          duplicateSelection()
          return
        case "group":
          event.preventDefault()
          groupSelection()
          return
        case "ungroup":
          event.preventDefault()
          ungroupSelection()
          return
        case "undo":
          event.preventDefault()
          undo()
          return
        case "redo":
          event.preventDefault()
          redo()
          return
        case "space":
          spaceHeld.current = true
          return
        case "edit-text": {
          if (selection.size !== 1) return
          const only = shapes.find((shape) => selection.has(shape.id))
          if (only === undefined || (!hasOwnWords(only) && only.kind !== "mermaid")) return
          event.preventDefault()
          openEditorOn(only)
          return
        }
        case "delete":
          if (selection.size === 0) return
          event.preventDefault()
          removeSelection()
          return
        case "nudge":
          if (selection.size === 0) return
          event.preventDefault()
          patch(nudgeOps(shapes, selection, command.dx, command.dy))
          return
        case "fit":
          event.preventDefault()
          fit()
          return
        case "actual":
          event.preventDefault()
          actual()
          return
        case "colour":
          event.preventDefault()
          setColoursOpen((open) => !open)
          return
        case "tool":
          event.preventDefault()
          pickTool(command.tool)
          return
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      updateSnapModifier(event)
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
  const subtitles = useRef(new Map<string, string>())
  const remember = (seen: TendBoardSession) => {
    if (seen.displayName.length > 0) names.current.set(seen.id, seen.displayName)
    if (seen.subtitle === undefined) subtitles.current.delete(seen.id)
    else subtitles.current.set(seen.id, seen.subtitle)
  }
  for (const station of stations) {
    for (const seen of station.sessions) {
      remember(seen)
    }
  }
  /* The session-owned station a session sits in, when it sits in one: the
     eyebrow prints where the session is. One map per stations snapshot. */
  const ownedPlaces = useMemo(() => {
    const places = new Map<string, string>()
    for (const station of stations) {
      if (ownerSessionIdOf(station) === undefined) continue
      for (const held of station.sessions) places.set(held.id, station.title)
    }
    return places
  }, [stations])
  const ownedPlaceOf = (sessionId: string): string | undefined => ownedPlaces.get(sessionId)
  const { same: sameGlance, held: glancesHeld } = useSameById<Glance>()
  const glanceFor = (shape: BoardShape): Glance | undefined => {
    if (shape.link === undefined) return sameGlance(shape.id, undefined)
    const linked = resolveSession?.(shape.link.session)
    if (linked !== undefined) remember(linked)
    const glance = glanceOf(shape.link.session, linked, names.current.get(shape.link.session), ownedPlaceOf(shape.link.session), "text" in shape ? shape.text : undefined)
    const subtitle = linked === undefined ? subtitles.current.get(shape.link.session) : linked.subtitle
    return sameGlance(shape.id, subtitle === undefined ? glance : { ...glance, subtitle })
  }
  /* One opener for every card: the latest `onOpenSession`, read when pressed. */
  const openSession = useRef(onOpenSession)
  openSession.current = onOpenSession
  const openLinked = useCallback((shape: BoardShape, how: SessionOpening) => {
    if (shape.link !== undefined) openSession.current?.(shape.link.session, how)
  }, [])
  /* The agent's signature on the presence label (h4 'pi · <what>'): the
     program that runs the session, shown by its MARK with the name as the
     mark's accessible name and the pill's tooltip (Brian, 2026-09-23 —
     a program is never named in text); a session without a program signs
     with its own short name. */
  const agentProgram = agentSelection === undefined ? undefined : resolveSession?.(agentSelection)?.conversation
  const agentName =
    agentSelection === undefined
      ? undefined
      : agentProgram !== undefined
        ? (agentProgram.programLabel ?? agentProgram.program)
        : shortName(resolveSession?.(agentSelection)?.displayName ?? names.current.get(agentSelection) ?? agentSelection)

  /* One selected box wears corner handles; a multi-selection wears a
     dashed box with its own four. */
  const handled = selection.size === 1 ? paintedShapes.find((shape) => selection.has(shape.id) && isResizable(shape)) : undefined
  const handleBox = handled === undefined || !isResizable(handled) ? undefined : { x: handled.x, y: handled.y, w: handled.w, h: handled.h }
  const groupBox = selection.size > 1 ? extentOf(world, selection) : undefined
  /* The box whose corners wear handles: the one resizable shape's, or the
     multi-selection's. */
  const cornerBox = handleBox ?? groupBox
  /* One selected arrow with a route of its own wears a handle per
     waypoint: grabbing one hands the route to the person. */
  const waypointArrow = waypointArrowOf(shapes, selection)
  /* The one selected arrow or line wears a handle at each end (BD-08):
     drag one and that end is re-pointed. */
  const endpointLine = endpointLineOf(shapes, selection)
  const endpointEnds = endpointLine === undefined ? undefined : arrowEnds(endpointLine, byId)
  const endHandles: readonly { readonly end: End; readonly point: BoardPoint }[] =
    endpointEnds === undefined ? [] : [{ end: "from", point: endpointEnds.from }, { end: "to", point: endpointEnds.to }]

  const openEditorOn = (shape: BoardShape) => {
    /* A path has no words; an evidence card's are the retained bytes, and a
       file card's are the file's own name; an HTML page keeps its document.
       A diagram opens its dedicated source editor. */
    if (shape.kind === "mermaid") {
      setEditor({ kind: "diagram", id: shape.id, value: shape.source, shown: shape.source })
      if (companion === "phone") {
        const room = viewport()
        moveCamera((held) => ({
          ...held,
          x: room.width / 2 - (shape.x + shape.w / 2) * held.scale,
          y: room.height * 0.27 - (shape.y + shape.h / 2) * held.scale,
        }))
      }
      return
    }
    if (!hasOwnWords(shape)) return
    setEditor({ kind: "shape", id: shape.id, value: shape.text ?? "" })
  }
  /* The diagram draft as typed, and — once the typing rests — as drawn. */
  const typeDiagram = (value: string) => {
    const standing = editorRef.current
    if (standing?.kind !== "diagram") return
    draftTimer.current?.()
    setEditor({ ...standing, value, refusal: undefined })
    draftTimer.current = diagramTimers.schedule(() => {
      draftTimer.current = undefined
      const held = editorRef.current
      if (held?.kind === "diagram" && held.id === standing.id) setEditor({ ...held, shown: held.value })
    }, DIAGRAM_DRAFT_MS)
  }
  const cancelDiagram = () => {
    draftTimer.current?.()
    draftTimer.current = undefined
    setEditor(undefined)
  }
  const commitEditor = () => {
    const standing = editorRef.current
    if (standing === undefined) return
    if (standing.kind === "diagram") {
      /* One `set` of the source, the exact bytes typed; nothing for an
         unchanged draft; and a draft the transport could not carry is
         refused in words and kept, never cut (BD-53). */
      const shape = byId.get(standing.id)
      if (shape === undefined || shape.kind !== "mermaid" || shape.source === standing.value) {
        cancelDiagram()
        return
      }
      /* What the daemon's decoder would refuse is refused here first, so
         the draft is never dropped for a refusal the editor can name. */
      if (standing.value.length === 0) {
        setEditor({ ...standing, refusal: DIAGRAM_EMPTY_REFUSAL })
        return
      }
      if (standing.value.length > BOARD_MAX_MERMAID_CHARS) {
        setEditor({ ...standing, refusal: `${SOURCE_TOO_LONG}, the most a diagram keeps. Shorten it to apply.` })
        return
      }
      const ops: BoardOp[] = [{ op: "set", id: standing.id, fields: { source: standing.value } }]
      const bytes = new TextEncoder().encode(JSON.stringify({ ...selector, board: activeId, ops })).length
      if (bytes > REQUEST_BODY_BOUND) {
        setEditor({ ...standing, refusal: `This source is ${bytes.toLocaleString("en-US")} bytes on the wire; the board takes up to ${REQUEST_BODY_BOUND.toLocaleString("en-US")}. Shorten it to apply.` })
        return
      }
      cancelDiagram()
      patch(ops)
      return
    }
    setEditor(undefined)
    switch (standing.kind) {
      case "shape": {
        const shape = byId.get(standing.id)
        if (shape === undefined || !hasOwnWords(shape) || (shape.text ?? "") === standing.value) return
        patch([{ op: "set", id: standing.id, fields: { text: standing.value } }])
        return
      }
      case "place":
        if (standing.value.trim().length === 0) return
        patch(coloured([{ op: "add", shape: { id: standing.id, kind: "text", x: standing.at.x, y: standing.at.y, text: standing.value } }]))
        setTool("select")
        return
      case "tab": {
        const name = standing.value.trim()
        if (name.length === 0 || name === boardFrom(boards, standing.board)?.name) return
        patch([{ op: "rename", name }], standing.board)
        return
      }
    }
  }

  /* Where the editor lays over the drawing, in the canvas's own pixels, in
     the shape's own size and weight. */
  const editorPlace = (() => {
    if (editor === undefined || editor.kind === "tab" || editor.kind === "diagram") return undefined
    const shape = paintedById.get(editor.id)
    if (shape === undefined) return undefined
    const anchor = textAnchorOf(shape, painted)
    if (anchor === undefined) return undefined
    const linked = isBox(shape) && glanceFor(shape) !== undefined
    const at = toScreen(linked ? { x: shape.x + CARD_PAD_X, y: shape.y + CARD_PAD_Y } : anchor.at)
    const width = shape.kind === "text" ? shape.wrapWidth ?? TEXT_SHAPE_MAX_WIDTH_PX
      : anchor.box === undefined ? TEXT_SHAPE_MAX_WIDTH_PX
      : Math.max(1, anchor.box.w - (linked ? CARD_PAD_X : BOARD_BOX_TEXT_INSET_PX) * 2)
    const px = linked ? CARD_TITLE_PX : shape.kind === "text" ? TEXT_SIZE_PX[shape.size ?? "s"] : TEXT_SIZE_PX.s
    const lines = shape.kind === "text" ? textShapeLines(shape) : isBox(shape) ? boxTextLines(shape) : wrapBoardText(editor.value, width)
    return { ...at, width: width * camera.scale, centered: shape.kind !== "text" && !linked,
      topAligned: linked, px, lineHeight: linked ? CARD_LINE(px) : LINE_OF(px),
      height: Math.max(1, lines.length) * (linked ? CARD_LINE(px) : LINE_OF(px)) * camera.scale,
      bold: linked || shape.kind === "text" && shape.bold === true }
  })()
  useLayoutEffect(() => {
    const input = textEditor.current
    if (input === null || editorPlace === undefined) return
    // Native scrollHeight includes its own soft wraps. Keep them visible even
    // when the shared estimate predicts fewer rows; do not rewrite the source.
    input.style.height = "0px"
    input.style.height = `${Math.max(editorPlace.height, input.scrollHeight)}px`
  })

  /** The sheet keeps the pointer for the gesture. A pointer forwarded from
   *  an HTML page's document is not the sheet's to capture (the browser
   *  never saw it here) — its moves and its release are forwarded too. */
  const capture = (event: React.PointerEvent<SVGSVGElement>) => {
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
      /* Forwarded: the page's document keeps it. */
    }
  }
  const startPan = (event: React.PointerEvent<SVGSVGElement>) => {
    pan.current = { x: event.clientX, y: event.clientY, cx: camera.x, cy: camera.y, moved: false }
    setPanning(true)
    holdGesture({ kind: "pan", from: toBoard(event) })
    capture(event)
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
  /** The handle a press landed on, read from the element the browser hit
   *  (a handle's square or its wider zone, BD-10): a corner of the one
   *  resizable shape or of the multi-selection's box, or a waypoint of
   *  the one selected arrow. */
  const handlesPressed = (event: React.PointerEvent<SVGSVGElement>): HandlesPressed => {
    const target = event.target as Element | null
    /* Duck-typed on purpose: the test DOM bridges HTMLElement, not Element. */
    /* The endpoint circles stand over waypoint squares. A press on a visible
       circle or square names that handle, even when their centres coincide;
       otherwise the earlier waypoint in the nearest search can steal an
       endpoint press. The wide transparent zones still arbitrate by distance. */
    const endTarget = target?.closest?.("[data-endpoint]:not([data-hit])") ?? null
    const end = endTarget?.getAttribute("data-endpoint")
    if (end === "from" || end === "to") return handleNamed(null, undefined, end)
    const waypointTarget = target?.closest?.("[data-waypoint]:not([data-hit])") ?? null
    const waypointIndex = Number(waypointTarget?.getAttribute("data-waypoint") ?? Number.NaN)
    if (Number.isInteger(waypointIndex)) return handleNamed(null, waypointIndex)
    /* On a tiny box even the visible corner squares overlap. Use the nearest
       corner for square and zone presses, not SVG paint order. */
    return (target?.closest?.("[data-hit], [data-handle], [data-waypoint], [data-endpoint]") ?? null) === null
      ? {}
      : zonePressed(toBoard(event), worldFor(event.pointerType))
  }
  const handleNamed = (corner: Corner | null, waypointIndex: number | undefined, end?: End): HandlesPressed => ({
    ...(corner === null || handled === undefined ? {} : { handle: { id: handled.id, corner } }),
    ...(corner === null || groupBox === undefined ? {} : { group: corner }),
    ...(waypointArrow === undefined || waypointIndex === undefined ? {} : { waypoint: { id: waypointArrow.id, index: waypointIndex } }),
    ...(endpointLine === undefined || (end !== "from" && end !== "to") ? {} : { endpoint: { id: endpointLine.id, end } }),
  })
  /** A press in a handle's zone (BD-10). The zone is the handle's only
   *  where it adds reach: its own square always grabs it, and the nearest
   *  handle to the press is the one grabbed, even when visible squares on a
   *  small selection overlap. Off the square, the zone gives way
   *  to what the pointer reaches beneath it: another shape, or the body
   *  of a selected one — a small shape stays draggable by its body — and
   *  keeps only a selected line's own reach, which its waypoints sit on. */
  const zonePressed = (at: BoardPoint, reached: PenWorld): HandlesPressed => {
    const box = cornerBox
    const handles: { readonly corner: Corner | null; readonly index?: number; readonly end?: End; readonly point: BoardPoint }[] = [
      ...(box === undefined ? [] : Object.entries(cornersOf(box)).map(([corner, point]) => ({ corner: corner as Corner, point }))),
      ...(waypointArrow?.points ?? []).map((point, index) => ({ corner: null, index, point })),
      ...endHandles.map(({ end, point }) => ({ corner: null, end, point })),
    ]
    const apart = (point: BoardPoint) => Math.max(Math.abs(point.x - at.x), Math.abs(point.y - at.y))
    const nearest = handles.reduce<(typeof handles)[number] | undefined>(
      (best, handle) => (best === undefined || apart(handle.point) < apart(best.point) ? handle : best),
      undefined,
    )
    if (nearest === undefined) return {}
    /* A tiny box can be smaller than the visible squares themselves. SVG
       then paints a handle over its whole body; keep a real body press a
       move. Only an axis on which opposite squares overlap needs a narrower
       inside-corner patch. The full outward hit rects are unchanged. */
    if (box !== undefined && nearest.corner !== null && at.x > box.x && at.x < box.x + box.w && at.y > box.y && at.y < box.y + box.h) {
      const reachX = box.w < 2 * handleSize ? box.w / 4 : handleSize
      const reachY = box.h < 2 * handleSize ? box.h / 4 : handleSize
      if (Math.abs(nearest.point.x - at.x) > reachX || Math.abs(nearest.point.y - at.y) > reachY) return {}
    }
    if (apart(nearest.point) > handleSize) {
      const under = hitIn(reached, at)
      if (under !== undefined && !(selection.has(under.id) && (isLine(under) || under.kind === "path"))) return {}
    }
    return handleNamed(nearest.corner, nearest.index, nearest.end)
  }
  const touchDown = (event: React.PointerEvent<SVGSVGElement>): boolean => {
    if (event.pointerType !== "touch") return false
    touches.current.set(event.pointerId, toSheet(event))
    if (touches.current.size < 2) {
      /* The Comment tool reads every pointer the same way: a finger's
         press is the sheet's to open a composer with. */
      if (!penSeen.current || tool === "comment") return false
      /* Pen-first: one finger is a hand on empty sheet, a pick on a shape,
         and a handle's grab on a handle. */
      const at = toBoard(event)
      const fingerWorld = worldFor(event.pointerType)
      const handles = handlesPressed(event)
      const onHandle = handles.handle !== undefined || handles.group !== undefined || handles.waypoint !== undefined || handles.endpoint !== undefined
      const under = hitIn(fingerWorld, at)
      if (under === undefined && !onHandle) {
        fingerTool.current = "hand"
        startPan(event)
        return true
      }
      fingerTool.current = "select"
      holdGesture(penDown("select", fingerWorld, { at, shift: false, pointerType: "touch", ...handles }))
      capture(event)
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
    capture(event)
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
    if (editor !== undefined) {
      if (editor.kind === "diagram") commitEditor()
      return
    }
    /* The palm beside a pen that is down: nothing — not even the last
       press, so the dblclick the pen's two taps make stays the pen's. */
    if (event.pointerType === "touch" && penDownId.current !== null) return
    lastPressType.current = event.pointerType
    setHandleHand(pointerOf(event.pointerType) === "mouse" ? "fine" : "coarse")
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
    /* The Comment tool: a press on a shape opens the composer on it, at the
       point pressed — a mouse, a finger or a pencil alike; the bare sheet
       pans, so the drawing can still be moved under the hand. */
    if (tool === "comment") {
      const at = toBoard(event)
      const under = hitIn(worldFor(event.pointerType), at)
      if (under === undefined) {
        startPan(event)
        return
      }
      startComment(under, at)
      return
    }
    /* A press on a linked card is the card's (its click opens the
       session), never a pick or a drag of the shape under it — a gone
       card's click only selects (h4). A FILE card stays an ordinary shape
       under the hand (DK-04: placed, moved, connected by arrows), so its
       press runs the gesture and the open is read at a still release. */
    const target = event.target as Element | null
    const card = target?.closest?.("[data-glance]") ?? null
    if (card !== null && card.getAttribute("data-gone") === null) return
    const at = toBoard(event)
    const next = penDown(tool, worldFor(event.pointerType), {
      at,
      shift: event.shiftKey,
      pointerType: pointerOf(event.pointerType),
      ...handlesPressed(event),
    })
    if (next.kind === "pan") {
      startPan(event)
      return
    }
    holdGesture(next)
    capture(event)
  }
  /* An HTML page's document hands its pointer and its unusable wheel to
     the sheet as the sheet's own events, so the gesture above runs as if
     the press had landed on the box. */
  const forwardPointer = (facts: HtmlPointerFacts) => {
    const element = svg.current
    if (element === null) return
    const { type, ...init } = facts
    element.dispatchEvent(new window.PointerEvent(type, { ...init, bubbles: true, cancelable: true, isPrimary: true }))
  }
  const forwardWheel = (facts: HtmlWheelFacts) => {
    const element = svg.current
    if (element === null) return
    element.dispatchEvent(new window.WheelEvent("wheel", { ...facts, bubbles: true, cancelable: true }))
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
    paintGesture(penMove(gestureRef.current, worldFor(event.pointerType), toBoard(event), event.shiftKey, event.metaKey || event.ctrlKey))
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
    const at = toBoard(event)
    /* A still press on a file card opens what it names (DK-04). It is read
       here, at the release, because the sheet captured the pointer at the
       press — the browser fires the click at the sheet, never at the card —
       and because a press that travels is the card being moved (select) or
       drawn over (smart, pencil), not opened. A shift press is a pick, as
       on any shape; the drawing tools' presses stay their own. "Still" is
       the pen's own reading, so a finger's tap opens the card here exactly
       when the pen would have picked it. */
    const reached = worldFor(event.pointerType)
    const pressed = stillPressedShape(standing, reached, at)
    /* A finger's double-tap on a diagram opens its source (BD-53) — only
       under a picking hand: a pen or a finger in an ink tool draws. */
    if (event.pointerType === "touch" && held === "select") {
      const tap: Tap = { at: toSheet(event), time: diagramTimers.now() }
      const pair = isDoubleTap(lastTap.current, tap)
      lastTap.current = pair ? undefined : tap
      if (pair && pressed?.kind === "mermaid") {
        openEditorOn(pressed)
        return
      }
    }
    if (pressed?.kind === "file" && onOpenCard !== undefined) {
      onOpenCard({
        ...pressed.source,
        ...(pressed.range === undefined ? {} : { range: { from: pressed.range.from, to: pressed.range.to } }),
      })
      return
    }
    const finalGesture = standing.kind === "move" || standing.kind === "resize" || standing.kind === "selection-box" || standing.kind === "box"
      ? penMove(standing, reached, at, event.shiftKey, event.metaKey || event.ctrlKey)
      : standing
    const effect = penUp(held, finalGesture, reached, at)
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
        /* The pick leaves the tool where it is: BD-04 asks for a pick, not
           a tool change. A finger's tap before any pen is seen, or a
           mouse's still click, in Pencil would otherwise land in Select
           and turn the next press on a shape into a move. */
        select(effect.ids)
        return
      case "edit":
        setEditor({ kind: "place", id: newShapeId(), at: effect.at, value: "" })
        return
      case "none":
        return
    }
  }
  const onDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    /* A double-click edits in any tool (BD-04) but two: the Comment tool,
       whose press is the composer's, and the pen in an ink tool, whose
       taps are ink. */
    if (tool === "comment" || (lastPressType.current === "pen" && INK_TOOLS.has(tool))) return
    /* The pointer capture the first press took retargets the dblclick to
       the svg itself in a real browser, so the shape is found by the
       point, never by the event's target. */
    const targeted = (event.target as Element | null)?.closest?.("[data-shape]")?.getAttribute("data-shape")
    const reached = worldFor(lastPressType.current)
    const shape = targeted === null || targeted === undefined ? hitIn(reached, toBoard(event)) : byId.get(targeted)
    if (shape === undefined) return
    if (doublePressOf(reached, shape) === "select") select([shape.id])
    else openEditorOn(shape)
  }

  const penWidth = penDownId.current === null ? undefined : pathWidthOfSum(pressures.current)
  const drafted =
    penWidth === undefined
      ? previewOf(gesture, world)
      : previewOf(gesture, world).map((shape) => (shape.kind === "path" ? { ...shape, width: penWidth } : shape))
  /* A move, a resize, a group scale or a re-pointed route is drawn as the
     shapes themselves at the live geometry (BD-06), and what is anchored to
     them follows; only a shape still to be made is a dashed preview. */
  const liveEdit = isLiveEdit(gesture)
  const held = liveEdit ? drafted : NO_SHAPES
  const preview = liveEdit ? NO_SHAPES : drafted
  if (held.length === 0) liveRouter.reset()
  const live = held.length === 0 ? undefined : liveBoardOf(paintedShapes, held, liveRouter.routes(paintedShapes, held))
  const livePainted = live === undefined ? painted : paintedOf(live.shapes)
  const erasing = erasingOf(gesture)
  const bindTargetId = bindTargetOf(gesture)
  const bindTarget = bindTargetId === undefined ? undefined : livePainted.byId.get(bindTargetId)
  const bindTargetExtent =
    bindTarget === undefined || isBox(bindTarget) || bindTarget.kind === "html" || bindTarget.kind === "file"
      ? undefined
      : extentOf({ shapes: livePainted.shapes, selection, ends: (line) => arrowEnds(line, livePainted.byId) }, new Set([bindTarget.id]))
  const bindTargetRoute = bindTarget !== undefined && isLine(bindTarget) ? arrowRoute(bindTarget, livePainted.byId) : undefined
  const bindTargetLabel = bindTarget !== undefined && isLine(bindTarget) && bindTarget.text?.trim() && bindTargetRoute !== undefined
    ? (() => {
        const label = boardArrowLabel(bindTarget, routeMidpoint(bindTargetRoute), livePainted.shapes)
        return { x: label.x - label.width / 2, y: label.y - label.height / 2, w: label.width, h: label.height }
      })()
    : undefined
  /* Half a handle's square, and half its zone, in board units. */
  const handleSize = screenToBoard(HANDLE_PX[handleHand] / 2, camera.scale)
  const handleReach = screenToBoard(HANDLE_HIT_PX[handleHand] / 2, camera.scale)
  /* The handles stand down mid-gesture and under an agent's selection. */
  const handlesShown = gesture.kind === "idle" && agentSelection === undefined
  const marquee = gesture.kind === "marquee" ? normalizeBox(gesture.from, gesture.to) : undefined
  const diagramSurface: DiagramSurface = {
    cache: diagramsHeld,
    theme: diagramTheme,
    settled: gesture.kind === "idle" && !panning && pinch.current === null,
    onScreen: true,
  }
  /* A diagram outside the camera's view draws from a surface that asks
     for nothing, so Mermaid loads only for a diagram on screen. */
  const shown = shownBox(camera, canvasViewport)
  const offScreenSurface: DiagramSurface = { ...diagramSurface, onScreen: false }
  const surfaceFor = (shape: BoardShape): DiagramSurface =>
    shape.kind === "mermaid" && !boxesTouch(shape, shown) ? offScreenSurface : diagramSurface

  /* The selection's island (h4): 8px above the selection's box, in screen
     space, kept inside the sheet — and flipped beneath when the top has
     no room. Measured after it mounts; a guess before. */
  const selectedShapes = shapes.filter((shape) => selection.has(shape.id))
  const island = selectedShapes.length === 0 || gesture.kind !== "idle" || agentSelection !== undefined ? undefined : boundsOf(selectedShapes, shapes)
  useLayoutEffect(() => {
    const element = islandRef.current
    if (element === null) return
    const rect = element.getBoundingClientRect()
    if (!islandWrapped.current && rect.width > 0) islandNatural.current = rect.width
    if (rect.width > 0 && rect.height > 0 && (rect.width !== islandSize.width || rect.height !== islandSize.height)) {
      setIslandSize({ width: rect.width, height: rect.height })
    }
  })
  const sheetRoom = () => {
    const sheetRect = sheet.current?.getBoundingClientRect()
    return {
      width: sheetRect === undefined || sheetRect.width === 0 ? FALLBACK_VIEWPORT.width : sheetRect.width,
      height: sheetRect === undefined || sheetRect.height === 0 ? FALLBACK_VIEWPORT.height : sheetRect.height,
    }
  }
  const islandPlace = island === undefined
    ? undefined
    : islandPlaceOf(
        { top: toScreen({ x: island.x, y: island.y }), bottom: toScreen({ x: island.x + island.w, y: island.y + island.h }) },
        sheetRoom(),
        islandSize,
        islandNatural.current,
        handleHand,
      )
  const diagramEditorPlace = ((): DiagramEditorPlace | undefined => {
    if (editor?.kind !== "diagram") return undefined
    const shape = paintedById.get(editor.id)
    if (shape === undefined || shape.kind !== "mermaid") return undefined
    const room = sheetRoom()
    if (companion === "phone") {
      const visual = typeof window === "undefined" ? undefined : window.visualViewport
      const sheetRect = sheet.current?.getBoundingClientRect()
      const visibleBottom = visual === undefined || visual === null ? undefined : visual.offsetTop + visual.height
      const bottom = sheetRect === undefined || visibleBottom === undefined ? 0 : Math.max(0, sheetRect.bottom - visibleBottom)
      const visible = visual === undefined || visual === null ? room.height : Math.min(room.height, visual.height)
      return { kind: "sheet", height: Math.round(visible * DIAGRAM_SHEET_SHARE), bottom }
    }
    const at = toScreen({ x: shape.x, y: shape.y })
    const offset = sheet.current === null || svg.current === null ? 0 : svg.current.getBoundingClientRect().top - sheet.current.getBoundingClientRect().top
    return diagramPanelPlace({ left: at.left, top: at.top + offset, width: shape.w * camera.scale, height: shape.h * camera.scale }, room)
  })()
  const islandRaw = islandModelOf(selectedShapes, (id) => glanceOf(id, resolveSession?.(id), names.current.get(id)).gone)
  /* Delegate… only where an intake can answer it (never in a window of its own). */
  const islandModel = onDelegate === undefined ? { ...islandRaw, verbs: islandRaw.verbs.filter((verb) => verb !== "delegate") } : islandRaw
  const textShapes = selectedShapes.filter((shape): shape is Extract<BoardShape, { kind: "text" }> => shape.kind === "text")
  /* A diagram carries no colour on the wire — Mermaid draws it in the
     board's theme — so the swatches recolour the rest of the selection and
     never ask the daemon to paint a diagram, which it would refuse. */
  const colourable = selectedShapes.filter((shape) => shape.kind !== "mermaid")
  const selectionColor = (() => {
    const colors = new Set(colourable.map(colorOf))
    return colors.size === 1 ? [...colors][0] : undefined
  })()
  const recolour = (color: BoardColor) => {
    if (colourable.length === 0) return
    patch(colourable.map((shape) => ({ op: "set", id: shape.id, fields: { color } }) as BoardOp))
  }
  const textSize = textShapes.length > 0 && textShapes.every((shape) => (shape.size ?? "s") === (textShapes[0]!.size ?? "s")) ? textShapes[0]!.size ?? "s" : undefined
  const textBold = textShapes.length > 0 && textShapes.every((shape) => shape.bold === true)
  /* S · M · L · B act on the selection's text (h4): the text shapes carry
     size and bold on the wire; a box's label has one size (ledger). */
  const setText = (fields: Record<string, unknown>) => {
    if (textShapes.length === 0) return
    patch(textShapes.map((shape) => ({ op: "set", id: shape.id, fields }) as BoardOp))
  }
  /* The Ends control (BD-58) acts on the selection's arrows and lines: one
     patch of a `set` per line, so one undo step; a mixed selection shows
     "mixed" and lands together on the next choice. */
  const lineShapes = selectedShapes.filter(isLine)
  const endsModel = endsModelOf(lineShapes)
  const setEnds = (ops: readonly BoardOp[]) => {
    if (ops.length > 0) patch(ops)
  }
  const linkBox = islandModel.box
  const relink = (picked: string) => {
    if (linkBox === undefined) return
    patch(
      linkBox.link === undefined
        ? [{ op: "link", id: linkBox.id, session: picked }]
        : [
            { op: "unlink", id: linkBox.id },
            { op: "link", id: linkBox.id, session: picked },
          ],
    )
    setLinkPicker(false)
  }
  const islandVerb = (verb: IslandVerbName) => {
    switch (verb) {
      case "delegate":
        if (linkBox !== undefined && activeId !== undefined) onDelegate?.(linkBox, activeId)
        return
      case "link":
      case "relink":
        setLinkPicker((open) => !open)
        return
      case "open-beside":
        if (linkBox !== undefined) openLinked(linkBox, "beside")
        return
      case "unlink":
        if (linkBox !== undefined) patch([{ op: "unlink", id: linkBox.id }])
        return
      case "group":
        groupSelection()
        return
      case "ungroup":
        ungroupSelection()
        return
      case "duplicate":
        duplicateSelection()
        return
      case "delete":
        removeSelection()
        return
    }
  }

  /* The presence label (h4): the agent's dashed presence outline wears its
     hand — 'pi · <what>' — at the outline's top-right corner. */
  const presenceBox = agentSelection === undefined || selectedShapes.length === 0 ? undefined : boundsOf(selectedShapes, shapes)
  const presencePlace =
    presenceBox === undefined
      ? undefined
      : { left: toScreen({ x: presenceBox.x + presenceBox.w, y: presenceBox.y }).left + 8, top: toScreen({ x: 0, y: presenceBox.y }).top - 4 }

  const touchUi = companion !== undefined
  const cursorKey = panning ? "panning" : spaceHeld.current || tool === "hand" ? "hand" : tool
  const shapePointer = tool === "select" ? "cursor-move" : "cursor-pointer"
  const cameraViewport = [
    -camera.x / camera.scale,
    -camera.y / camera.scale,
    canvasViewport.width / camera.scale,
    canvasViewport.height / camera.scale,
  ].join(" ")
  const boardMenuItems: readonly MenuItem[] =
    boardMenu === undefined
      ? []
      : [
          { label: "Rename", onSelect: () => { setBoardMenu(undefined); setEditor({ kind: "tab", board: boardMenu.id, value: boardFrom(boards, boardMenu.id)?.name ?? "" }) } },
          { label: "Archive", danger: true, onSelect: () => { setBoardMenu(undefined); archiveBoard(boardMenu.id) } },
        ]
  const zoomMenuItems: readonly MenuItem[] = [
    { label: "Fit", kbd: "⇧1", onSelect: () => { setZoomMenu(false); fit() } },
    { label: "100%", kbd: "⇧0", onSelect: () => { setZoomMenu(false); actual() } },
    { label: "50%", onSelect: () => { setZoomMenu(false); moveCamera((held) => ({ ...held, scale: 0.5 })) } },
    { label: "200%", onSelect: () => { setZoomMenu(false); moveCamera((held) => ({ ...held, scale: 2 })) } },
  ]

  /* ——— the comments (D1–D3) ——— */
  /* Every comment the board holds, numbered by its place on the board. */
  const comments: readonly BoardComment[] = board?.comments ?? []
  const numbered = comments.map((comment, index) => ({ comment, number: index + 1 }))
  const drafts = numbered.filter((entry) => entry.comment.state === "draft")
  const commenting = tool === "comment"
  const phone = companion === "phone"
  const stripBottom = phone ? toolStripBottom ?? PHONE_STRIP_BOTTOM : 12
  /* The panel stands in a band of its own at the sheet's right, and the
     drawing narrows to make room rather than being covered by it — on a
     sheet wide enough. A narrower sheet (the desk's board beside its
     chat, the iPad's, the phone) keeps its drawing whole: the batch rides
     a bar above the strip and the list opens where the bar stood — inside
     the sheet, never over the chat or the sidebar; the phone's is a
     bottom sheet. */
  const reserve = commenting && !phone && board !== undefined ? panelReserveOf(sheetRoom().width) : 0
  const docked = reserve > 0
  const bar = commenting && board !== undefined && !docked
  const barBottom = stripBottom + (phone ? 60 : touchUi ? 56 : 50)
  const composerRoom = () => {
    const room = sheetRoom()
    return { width: Math.max(0, room.width - reserve), height: room.height }
  }
  /* What the open composer is about, on the sheet: never laid over. For
     an element inside a page, the element's box (kept inside the page's),
     so the composer stands beside the heading, not beside the whole page. */
  const composerAvoid = (target: BoardCommentTarget): { left: number; right: number; top: number; bottom: number } | undefined => {
    /* Mid-gesture, the shape as it stands under the hand (BD-06). */
    const box = extentOf({ ...world, shapes: livePainted.shapes, ends: (line) => arrowEnds(line, livePainted.byId) }, new Set([target.shape]))
    if (box === undefined) return undefined
    const found = target.element === undefined ? undefined : htmlFrames.current.get(target.shape)?.locate(target.element.selector)
    const inside = (value: number, size: number) => Math.min(Math.max(value, 0), size)
    const corner = toScreen(found === undefined ? box : { x: box.x + inside(found.x, box.w), y: box.y + inside(found.y, box.h) })
    const far = toScreen(found === undefined
      ? { x: box.x + box.w, y: box.y + box.h }
      : { x: box.x + inside(found.x + found.w, box.w), y: box.y + inside(found.y + found.h, box.h) })
    return { left: corner.left, right: far.left, top: corner.top + svgTop, bottom: far.top + svgTop }
  }
  const sessionName = (id: string): string =>
    resolveSession?.(id)?.displayName ??
    names.current.get(id) ??
    stations.flatMap((station) => station.sessions).find((held) => held.id === id)?.displayName ??
    id
  const commentNames: CommentNames = {
    session: sessionName,
    station: (id) => stations.find((station) => station.id === id)?.title ?? id,
  }
  /* The svg's offset inside the sheet: the pins and the composer are laid
     over the sheet, the camera speaks for the svg. Read once a render,
     like the pins' edge — never once a pin. */
  const svgTop = board === undefined || sheet.current === null || svg.current === null
    ? 0
    : svg.current.getBoundingClientRect().top - sheet.current.getBoundingClientRect().top
  const pinEdge = board === undefined ? 0 : sheetRoom().width - reserve
  /* A pin's place on the sheet now: on the shape as it stands, on the
     element the page still shows (the tick re-reads it after a scroll). */
  void htmlTick
  const pinPlace = (target: BoardCommentTarget) => {
    /* Mid-gesture, the pin rides the shape where it is drawn (BD-06). */
    const now = livePainted.byId.get(target.shape)
    const frame = htmlFrames.current.get(target.shape)
    const anchor = pinAnchor(target, now, frame === undefined ? undefined : frame.locate)
    const screen = toScreen(anchor.at)
    /* A pin whose anchor is on the sheet stands whole on it: one at the
       very edge steps in by its own width rather than being cut. */
    const left = screen.left <= pinEdge && screen.left > pinEdge - PIN_PX ? pinEdge - PIN_PX : screen.left
    /* Over a shape smaller than two pins on screen, a pin is a dot. */
    const box = boxOf(now)
    const small = box !== undefined && (box.w * camera.scale < 2 * PIN_PX || box.h * camera.scale < 2 * PIN_PX)
    return { left, top: screen.top + svgTop, removed: anchor.removed, stale: anchor.stale, small, now }
  }
  const pinOf = (id: string, number: number, target: BoardCommentTarget, state: BoardCommentState, replies: number): PinView => {
    const place = pinPlace(target)
    return { id, number, left: place.left, top: place.top, state, replies, label: targetLabel(target, place.now), removed: place.removed, stale: place.stale, small: place.small }
  }
  const pins: PinView[] = board === undefined ? [] : spreadPins([
    ...numbered
      .filter((entry) => showResolved || entry.comment.state !== "resolved" || (composer?.kind === "open" && composer.id === entry.comment.id))
      .map(({ comment, number }) => pinOf(comment.id, number, comment.target, comment.state, comment.replies?.length ?? 0)),
    /* The comment being written: its pin stands where it will land. */
    ...(composer?.kind === "new"
      ? [{ ...pinOf("new", comments.length + 1, composer.target, "draft", 0), removed: false, provisional: true }]
      : []),
  ], touchUi ? PIN_STEP_TOUCH_PX : PIN_STEP_PX)
  const openComment = composer?.kind === "open" ? numbered.find((entry) => entry.comment.id === composer.id) : undefined
  const composerView = (() => {
    if (composer === undefined || board === undefined) return undefined
    const about = composer.kind === "new"
      ? { target: composer.target, number: comments.length + 1, pin: "new", key: `new:${composer.target.shape}:${composer.target.element?.selector ?? ""}` }
      : openComment === undefined
        ? undefined
        : { target: openComment.comment.target, number: openComment.number, pin: openComment.comment.id, key: openComment.comment.id }
    if (about === undefined) return undefined
    const place = pinPlace(about.target)
    const pin = pins.find((held) => held.id === about.pin)
    return { number: about.number, label: targetLabel(about.target, place.now), detail: targetDetail(about.target, place.now), anchor: { left: pin?.left ?? place.left, top: pin?.top ?? place.top }, avoid: composerAvoid(about.target), key: about.key }
  })()
  /* Who the batch goes to: a session's board goes to that session; a
     station's board to a session hosted there or linked on it — the
     daemon refuses anyone else, so nobody else is offered. */
  const recipientOptions: readonly { id: string; name: string }[] = (() => {
    if ("session" in address) return [{ id: address.session, name: sessionName(address.session) }]
    const hosted = stations.find((station) => station.id === address.station)?.sessions.filter((held) => held.conversation !== undefined) ?? []
    const linked = shapes.flatMap((shape) => (shape.link === undefined ? [] : [shape.link.session]))
    return [...new Set([...hosted.map((held) => held.id), ...linked])].map((id) => ({ id, name: sessionName(id) }))
  })()
  const recipientTo = "session" in address ? address.session : recipientChoice ?? (recipientOptions.length === 1 ? recipientOptions[0]!.id : undefined)
  /* One verb at a time; the daemon's sentence stays until the next one. */
  const runComment = (work: () => Promise<void>) => {
    if (activeId === undefined || commentBusy) return
    setCommentBusy(true)
    setCommentError(undefined)
    work()
      .catch((error: unknown) => setCommentError(error instanceof Error && error.message.length > 0 ? error.message : "refused"))
      .finally(() => setCommentBusy(false))
  }
  const commentAddress = (board = activeId ?? "") => ({ ...selector, board })
  /* A verb that landed closes its composer — if it is still the one open. */
  const closeOpen = (id: string) => setComposer((held) => (held?.kind === "open" && held.id === id ? undefined : held))
  const addDraft = (target: BoardCommentTarget, body: string, board?: string) =>
    runComment(() => client.boardComments.draft({ ...commentAddress(board), target, body }).then(() => setComposer((held) => (held?.kind === "new" && held.target === target ? undefined : held))))
  const rewriteDraft = (id: string, body: string, board?: string) =>
    runComment(() => client.boardComments.draft({ ...commentAddress(board), comment: id, body }).then(() => closeOpen(id)))
  const deleteComment = (id: string) =>
    runComment(() => client.boardComments.delete({ ...commentAddress(), comment: id }).then(() => closeOpen(id)))
  const replyComment = (id: string, body: string, landed: () => void) =>
    runComment(() => client.boardComments.reply({ ...commentAddress(), comment: id, body }).then(landed))
  const resolveComment = (id: string, resolved: boolean) =>
    runComment(() => client.boardComments.resolve({ ...commentAddress(), comment: id, resolved }))
  /* The drafts this device shows ticked, by id: never one it has not
     shown, never one the person held back. */
  const going = drafts.filter((entry) => !heldBack.has(entry.comment.id)).map((entry) => entry.comment.id)
  const sendDrafts = (ids: readonly string[]) => {
    const to = recipientTo
    if (to === undefined || ids.length === 0) return
    setSendWord(undefined)
    runComment(() => client.boardComments.send({ ...commentAddress(), to, comments: [...ids] }).then((answer) => setSendWord(`Sent ${answer.sent.length} to ${sessionName(to)}`)))
  }
  const holdBack = (id: string, held: boolean) =>
    setHeldBack((standing) => {
      const next = new Set(standing)
      if (held) next.add(id)
      else next.delete(id)
      return next
    })
  const openPin = (id: string) => {
    composerOpener.current = id
    setComposer({ kind: "open", id, board: activeId ?? "" })
  }
  const closeComments = () => {
    setComposer(undefined)
    setCommentList(false)
    setTool("select")
  }
  /* A page's hooks, one object per shape for as long as its picking state
     stands: the functions read the latest sheet through a ref, so a
     memoised page is not re-rendered by a render that changed nothing of
     its own. */
  const htmlLatest = useRef({ startComment, forwardPointer, forwardWheel, byId: paintedById })
  htmlLatest.current = { startComment, forwardPointer, forwardWheel, byId: paintedById }
  const htmlHooksHeld = useRef(new Map<string, HtmlShapeHooks>())
  const retainedReport = useRef(onRetainedShapeCaches)
  retainedReport.current = onRetainedShapeCaches
  /* A board revision may remove shapes that no longer call glanceFor or
     htmlHooksOf. Retire their retained values once per painted board, never
     on a pointermove whose board object did not change. */
  useEffect(() => {
    const present = new Set(shapes.map((shape) => shape.id))
    for (const id of glancesHeld.current.keys()) if (!present.has(id)) glancesHeld.current.delete(id)
    for (const id of htmlHooksHeld.current.keys()) if (!present.has(id)) htmlHooksHeld.current.delete(id)
    for (const id of htmlFrames.current.keys()) if (!present.has(id)) htmlFrames.current.delete(id)
    retainedReport.current?.({ glances: glancesHeld.current.size, htmlHooks: htmlHooksHeld.current.size })
  }, [board])
  const htmlHooksOf = (shape: BoardShape): HtmlShapeHooks => {
    const picked = composer?.kind === "new" && composer.target.shape === shape.id ? composer.target.element?.selector : undefined
    const held = htmlHooksHeld.current.get(shape.id)
    if (held !== undefined && held.picking === commenting && held.picked === picked) return held
    const id = shape.id
    const hooks: HtmlShapeHooks = {
      picking: commenting,
      ...(picked === undefined ? {} : { picked }),
      /* An element picked, or the page itself (its root or body): a comment
         on the shape at the point, and no element. */
      onPick: held?.onPick ?? ((element, at) => {
        const now = htmlLatest.current.byId.get(id)
        if (now === undefined || !isResizable(now)) return
        htmlLatest.current.startComment(now, { x: now.x + at.x, y: now.y + at.y }, element)
      }),
      forward: held?.forward ?? ((facts) => htmlLatest.current.forwardPointer(facts)),
      forwardWheel: held?.forwardWheel ?? ((facts) => htmlLatest.current.forwardWheel(facts)),
      onScroll: held?.onScroll ?? (() => setHtmlTick((tick) => tick + 1)),
      onFrame: held?.onFrame ?? ((frame) => {
        if (frame === undefined) htmlFrames.current.delete(id)
        else htmlFrames.current.set(id, frame)
        setHtmlTick((tick) => tick + 1)
      }),
    }
    htmlHooksHeld.current.set(id, hooks)
    return hooks
  }
  const panelRows = numbered.map(({ comment, number }) => ({ comment, number, label: targetLabel(comment.target, paintedById.get(comment.target.shape)) }))

  return (
    <section
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col"
      aria-label="Board"
      data-tool={cursorKey}
      data-sheet=""
    >
      {/* The sheet IS the pane (h4): the dot grid inside only — the drawn
          surface with a 22px grid of line_strong dots (gen_board.py). */}
      <div
        ref={sheet}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-surface bg-[radial-gradient(circle,var(--color-line-strong)_0.8px,transparent_0.9px)] bg-[length:22px_22px]"
      >
        <div className="relative flex min-h-0 flex-1" style={{ paddingRight: reserve }}>
          <svg
            ref={svg}
            className={`block min-h-0 w-full flex-1 touch-none select-none outline-none ${CURSOR_OF[cursorKey] ?? "cursor-default"}`}
            role="img"
            tabIndex={-1}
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
            /* A card carried in from a desk (DK-04). */
            onDragOver={onDragOver}
            onDragLeave={() => setCarried(null)}
            onDrop={onDrop}
          >
            {carried === null ? null : (
              /* Where it would land: the card's own outline, dashed, so the
                 release is aimed rather than guessed. */
              <rect
                data-board-drop-footprint={carried.kind}
                x={carried.at.x}
                y={carried.at.y}
                width={CARD_DROP_BOX[carried.kind].w}
                height={CARD_DROP_BOX[carried.kind].h}
                rx={8}
                className="fill-accent-wash stroke-accent stroke-[1.5] pointer-events-none"
                strokeDasharray="6 4"
              />
            )}
            {/* The handles' zones lie beneath every shape (BD-10): what is
                painted over one — a card, a neighbour, the selection's own
                outline — takes its own press, and the squares above it all
                are the handles themselves. */}
            {handlesShown ? (
              <g data-handle-zones="">
                {cornerBox === undefined
                  ? null
                  : Object.entries(cornersOf(cornerBox)).map(([corner, point]) => (
                      <HandleZone
                        key={corner}
                        box={zoneOf(point, handleReach, corner as Corner)}
                        className={cornerCursor(corner as Corner)}
                        attributes={{ "data-handle": corner }}
                      />
                    ))}
                {(waypointArrow?.points ?? []).map((point, index) => (
                  <HandleZone key={index} box={zoneOf(point, handleReach)} className="cursor-move" attributes={{ "data-waypoint": index }} />
                ))}
                {endHandles.map(({ end, point }) => (
                  <HandleZone key={end} box={zoneOf(point, handleReach)} className="cursor-move" attributes={{ "data-endpoint": end }} />
                ))}
              </g>
            ) : null}
            {paintedShapes.map((standing) => {
              /* What the hand holds, and every line anchored to it, is drawn
                 from the live board; a moving page keeps its document. */
              const following = live?.touched.has(standing.id) === true
              const shape = following ? (livePainted.byId.get(standing.id) ?? standing) : standing
              const glance = glanceFor(shape)
              const selected = selection.has(shape.id)
              return (
                <Shape
                  key={shape.id}
                  shape={shape}
                  {...(shape.kind === "html" ? { html: htmlHooksOf(shape) } : {})}
                  painted={following ? livePainted : painted}
                  editing={editor !== undefined && editor.kind !== "tab" && editor.id === shape.id}
                  selected={selected}
                  /* The ring's pad and its owner are a selected shape's alone:
                     handed only to it, a zoom (a pinch, ⌘-wheel) leaves every
                     other shape's element untouched. */
                  {...(selected ? { presence: agentSelection !== undefined, scale: camera.scale } : {})}
                  pointer={shapePointer}
                  {...(glance === undefined
                    ? {}
                    : {
                        glance,
                        open: shape.link !== undefined && openSessionIds.has(shape.link.session),
                        onOpenLinked: openLinked,
                      })}
                  {...(onOpenCard === undefined || shape.kind !== "file" ? {} : { openable: true })}
                  {...(shape.kind !== "file" || reachOf === undefined ? {} : { reach: reachOf(shape.source) })}
                  erasing={erasing.has(shape.id)}
                  {...(onShapePainted === undefined ? {} : { onPainted: onShapePainted })}
                  {...(shape.kind === "mermaid" ? { diagram: surfaceFor(shape) } : {})}
                />
              )
            })}
            {preview.map((shape) => (
              <Shape key={shape.id} shape={shape} painted={undrafted} selected={false} preview {...(shape.kind === "mermaid" ? { diagram: surfaceFor(shape) } : {})} {...(onShapePainted === undefined ? {} : { onPainted: onShapePainted })} />
            ))}
            {(gesture.snap?.guides ?? []).map((guide) => (
              <line
                key={guide.axis}
                data-snap-guide={guide.axis}
                className="pointer-events-none stroke-board-selection"
                strokeWidth={1 / camera.scale}
                {...(guide.axis === "x"
                  ? { x1: guide.at, x2: guide.at, y1: guide.from, y2: guide.to }
                  : { x1: guide.from, x2: guide.to, y1: guide.at, y2: guide.at })}
              />
            ))}
            {marquee === undefined ? null : (
              <rect
                data-marquee=""
                className="pointer-events-none fill-board-selection/15 stroke-board-selection stroke-1"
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
                className="pointer-events-none fill-none stroke-board-selection stroke-1"
                strokeDasharray="4 3"
                x={groupBox.x}
                y={groupBox.y}
                width={groupBox.w}
                height={groupBox.h}
              />
            )}
            {cornerBox === undefined || !handlesShown
              ? null
              : Object.entries(cornersOf(cornerBox)).map(([corner, point]) => (
                  <rect
                    key={corner}
                    data-handle={corner}
                    className={`fill-surface stroke-board-selection stroke-[1.5] ${cornerCursor(corner as Corner)}`}
                    x={point.x - handleSize}
                    y={point.y - handleSize}
                    width={handleSize * 2}
                    height={handleSize * 2}
                    rx={2 / camera.scale}
                  />
                ))}
            {/* A routed arrow's waypoints: grab one and the route is the
                person's own from then on. */}
            {waypointArrow === undefined || !handlesShown
              ? null
              : (waypointArrow.points ?? []).map((point, index) => (
                  <rect
                    key={index}
                    data-waypoint={index}
                    className="cursor-move fill-surface stroke-board-selection stroke-[1.5]"
                    x={point.x - handleSize}
                    y={point.y - handleSize}
                    width={handleSize * 2}
                    height={handleSize * 2}
                    rx={2 / camera.scale}
                  />
                ))}
            {/* An arrow's or a line's ends (BD-08): round, where the
                waypoints are square — drag one onto another shape. */}
            {!handlesShown
              ? null
              : endHandles.map(({ end, point }) => (
                  <circle
                    key={end}
                    data-endpoint={end}
                    className="cursor-move fill-surface stroke-board-selection stroke-[1.5]"
                    cx={point.x}
                    cy={point.y}
                    r={handleSize}
                  />
                ))}
            {/* The shape an end would bind to, outlined (BD-08). */}
            {focusMark === undefined ? null : (
              <rect
                data-board-focus={focusMark.isElement ? "element" : "shape"}
                x={focusMark.box.x - 4 / camera.scale}
                y={focusMark.box.y - 4 / camera.scale}
                width={focusMark.box.w + 8 / camera.scale}
                height={focusMark.box.h + 8 / camera.scale}
                rx={4 / camera.scale}
                strokeWidth={2 / camera.scale}
                className="pointer-events-none fill-none stroke-accent"
              />
            )}
            {bindTarget === undefined ? null : <BindTarget shape={bindTarget} extent={bindTargetExtent} route={bindTargetRoute} label={bindTargetLabel} scale={camera.scale} />}
          </svg>
          <span
            ref={penDot}
            aria-hidden="true"
            className="pointer-events-none absolute hidden size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink/40"
          />
        </div>

        {/* ——— the comments' chrome (D1–D3): the pins under every tool, the
            composer beside the one open, the batch panel while the Comment
            tool is on — the phone's bar and sheets in its stead. ——— */}
        {board === undefined ? null : (
          <CommentPins pins={pins} reserve={reserve} touch={touchUi} {...(composer?.kind === "open" ? { open: composer.id } : {})} onOpen={openPin} />
        )}
        {composer === undefined || composerView === undefined ? null : (
          <CommentComposer
            key={composerView.key}
            place={phone ? { kind: "sheet" } : { kind: "beside", anchor: composerView.anchor, room: composerRoom(), ...(composerView.avoid === undefined ? {} : { avoid: composerView.avoid }) }}
            number={composerView.number}
            label={composerView.label}
            detail={composerView.detail}
            {...(openComment === undefined ? {} : { comment: openComment.comment })}
            names={commentNames}
            busy={commentBusy}
            {...(commentError === undefined ? {} : { error: commentError })}
            {...(openComment === undefined ? {} : { unsent: unsentAnswers.current.get(openComment.comment.id) ?? "" })}
            onUnsent={(words) => {
              if (composer.kind !== "open") return
              if (words.length === 0) unsentAnswers.current.delete(composer.id)
              else unsentAnswers.current.set(composer.id, words)
            }}
            onAdd={(body) => { if (composer.kind === "new") addDraft(composer.target, body, composer.board) }}
            onRewrite={(body) => { if (composer.kind === "open") rewriteDraft(composer.id, body, composer.board) }}
            onDelete={() => { if (composer.kind === "open") deleteComment(composer.id) }}
            onReply={(body, landed) => { if (composer.kind === "open") replyComment(composer.id, body, landed) }}
            onResolve={(resolved) => { if (composer.kind === "open") resolveComment(composer.id, resolved) }}
            onClose={() => setComposer(undefined)}
          />
        )}
        {board !== undefined && commenting && (docked || commentList) ? (
          <CommentPanel
            layout={docked ? "side" : phone ? "sheet" : "float"}
            bottom={barBottom}
            rows={panelRows}
            showResolved={showResolved}
            onShowResolved={setShowResolved}
            recipient={{
              ...(recipientTo === undefined ? {} : { to: recipientTo }),
              options: recipientOptions,
              ...("session" in address ? {} : { onChoose: (id: string) => setRecipientChoice(id === "" ? undefined : id) }),
            }}
            names={commentNames}
            sending={commentBusy}
            {...(sendWord === undefined ? {} : { sent: sendWord })}
            {...(commentError === undefined || composer !== undefined ? {} : { error: commentError })}
            excluded={heldBack}
            onExclude={holdBack}
            onSend={sendDrafts}
            onOpen={(id) => { setCommentList(false); openPin(id) }}
            onDelete={deleteComment}
            onClose={docked ? closeComments : () => setCommentList(false)}
          />
        ) : null}
        {bar && (composer === undefined || !phone) && !commentList ? (
          <CommentBar
            drafts={going.length}
            {...(recipientTo === undefined ? {} : { toName: sessionName(recipientTo) })}
            sending={commentBusy}
            bottom={barBottom}
            onSend={() => sendDrafts(going)}
            onList={() => setCommentList(true)}
          />
        ) : null}
        {/* ——— the islands (h4) ——— */}
        {/* Boards: name pills · + (top-left); double-click renames; the
            pill's ⋯ archives; carried to the window's edge it detaches. */}
        <BoardTabs
          boards={ids.map((id) => ({ id, name: boardFrom(boards, id)?.name ?? id, active: id === activeId }))}
          {...(editor?.kind === "tab"
            ? {
                renaming: {
                  id: editor.board,
                  value: editor.value,
                  onInput: (value: string) => setEditor({ ...editor, value }),
                  onCommit: commitEditor,
                  onCancel: () => setEditor(undefined),
                },
              }
            : {})}
          onSelect={(id) => {
            if (!edgeDrag.current.consumed) switchBoard(id)
            edgeDrag.current.consumed = false
          }}
          onAdd={addBoard}
          onRename={(id) => setEditor({ kind: "tab", board: id, value: boardFrom(boards, id)?.name ?? "" })}
          onMore={(id, at) => setBoardMenu({ id, at })}
          menuOpen={boardMenu !== undefined}
          touch={touchUi}
          {...(onCarryOut === undefined || touchUi ? {} : { onPointerDown: beginEdgeDrag })}
        />
        {boardMenu === undefined ? null : (
          <div ref={floatingRef} className="fixed z-[var(--z-menu)]" style={{ left: boardMenu.at.x, top: boardMenu.at.y }}>
            <Menu label="Board" items={boardMenuItems} width={160} />
          </div>
        )}
        {board === undefined ? null : (
          <ZoomPill zoom={camera.scale} menuOpen={zoomMenu} onFit={fit} onActual={actual} onMenu={() => setZoomMenu((open) => !open)} />
        )}
        {zoomMenu ? (
          <div ref={floatingRef} className="absolute right-[10px] top-[44px] z-[6]">
            <Menu label="Zoom" items={zoomMenuItems} width={140} />
          </div>
        ) : null}
        {/* The other hands stand under the zoom pill, never on it. */}
        {viewer !== undefined && chips && !docked ? (
          <BoardViewerChips
            viewers={otherHands}
            self={ownFace ?? viewer}
            className="pointer-events-none absolute right-3 top-[48px] z-[2] flex items-center gap-1.5"
          />
        ) : null}

        {/* The selection island: N selected · swatches · S M L · B · the
            link verbs by the box's state · Duplicate · Delete. */}
        {commenting || islandPlace === undefined || editor !== undefined ? null : (
          <div
            ref={islandRef}
            className="absolute z-[4] w-max"
            style={{ left: islandPlace.left, top: islandPlace.top, ...(islandPlace.narrow ? { maxWidth: islandPlace.maxWidth } : {}) }}
            data-island=""
            data-island-narrow={islandPlace.narrow ? "" : undefined}
          >
            <Island
              tall={(islandWrapped.current = islandPlace.narrow) || (touchUi && endsModel !== undefined)}
              {...(islandPlace.narrow ? { className: "max-w-full flex-wrap justify-center gap-y-1 py-1" } : {})}
            >
              <span className="text-meta text-muted">{islandModel.count} selected</span>
              <IslandRule />
              {colourable.length === 0 ? null : (
                <>
                  <span className="flex items-center gap-[7px]" role="group" aria-label="Colour">
                    {SWATCHES.map((name) => (
                      <IslandSwatch
                        key={name}
                        colour={name}
                        on={selectionColor !== undefined && SWATCH_OF[selectionColor] === name}
                        onPick={() => recolour(COLOR_OF_SWATCH[name])}
                      />
                    ))}
                  </span>
                  <IslandRule />
                </>
              )}
              <span className="flex gap-[2px]">
                {(["s", "m", "l"] as const).map((size) => (
                  <IslandKey key={size} label={`Text size ${size.toUpperCase()}`} on={textSize === size} onPick={() => setText({ size })}>
                    {size.toUpperCase()}
                  </IslandKey>
                ))}
                <IslandKey label="Bold" on={textBold} bold onPick={() => setText({ bold: !textBold })}>
                  B
                </IslandKey>
              </span>
              {endsModel === undefined ? null : (
                <>
                  <IslandRule />
                  <EndsControl
                    model={endsModel}
                    touch={touchUi}
                    onFrom={(head) => setEnds(setEndsOps(lineShapes, { fromHead: head }))}
                    onTo={(head) => setEnds(setEndsOps(lineShapes, { toHead: head }))}
                    onSwap={() => setEnds(swapEndsOps(lineShapes))}
                    onDash={() => setEnds(toggleDashOps(lineShapes, endsModel))}
                  />
                </>
              )}
              <IslandRule />
              <span className="flex gap-[10px]">
                {islandModel.verbs.map((verb) => (
                  <IslandVerb key={verb} danger={verb === "delete"} onPress={() => islandVerb(verb)}>
                    {ISLAND_WORD[verb]}
                  </IslandVerb>
                ))}
              </span>
            </Island>
            {linkPicker && linkBox !== undefined ? (
              <div ref={floatingRef} className="absolute left-0 top-[36px] z-[6]">
                <LinkPicker
                  stations={stations}
                  owner={"session" in address ? address.session : ""}
                  {...(linkBox.link === undefined ? {} : { current: linkBox.link.session })}
                  onChoose={relink}
                  onClose={() => setLinkPicker(false)}
                />
              </div>
            ) : null}
          </div>
        )}

        {/* The agent's presence: its dashed presence outline wears its hand. */}
        {presencePlace === undefined || agentName === undefined ? null : (
          <div className="pointer-events-none absolute z-[3]" style={presencePlace} data-presence={agentSelection}>
            <Presence>
              {agentProgram === undefined ? (
                `${agentName} · ${agentHand ?? "here"}`
              ) : (
                <>
                  <ProgramFace program={agentProgram.program} label={agentName} icon={agentProgram.programIcon} size={12} />
                  {agentHand ?? "here"}
                </>
              )}
            </Presence>
          </div>
        )}

        {editor === undefined || editor.kind === "tab" || editorPlace === undefined ? null : (
          <textarea
            ref={textEditor}
            className={`absolute z-[2] m-0 resize-none rounded-[3px] border-0 bg-surface p-0 ring-1 ring-accent overflow-hidden font-sans text-ink outline-none${
              editorPlace.centered ? " -translate-x-1/2 text-center" : ""
            }${editorPlace.bold ? " font-semibold" : ""}`}
            aria-label="Shape text"
            autoFocus
            rows={1}
            style={{
              left: editorPlace.left,
              top: editorPlace.top + (sheet.current === null || svg.current === null ? 0 : svg.current.getBoundingClientRect().top - sheet.current.getBoundingClientRect().top),
              width: editorPlace.width,
              fontSize: editorPlace.px * camera.scale,
              lineHeight: `${editorPlace.lineHeight * camera.scale}px`,
              transform: editorPlace.topAligned ? undefined : "translateY(-50%)",
              tabSize: 4,
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
            }}
            value={editor.value}
            onInput={(event) => setEditor({ ...editor, value: event.currentTarget.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                commitEditor()
              }
            }}
            onBlur={commitEditor}
          />
        )}

        {editor?.kind !== "diagram" || diagramEditorPlace === undefined ? null : (
          <DiagramSourceEditor
            surface={diagramSurface}
            draft={editor.shown}
            value={editor.value}
            place={diagramEditorPlace}
            touch={touchUi}
            {...(editor.refusal === undefined ? {} : { refusal: editor.refusal })}
            onInput={typeDiagram}
            onCommit={commitEditor}
            onCancel={cancelDiagram}
          />
        )}

        {/* The tool strip: V H S R D O A L P T E · the colour well · undo/redo;
            key hints only with a hardware keyboard (h4). A phone's strip
            gives its foot to the diagram editor's sheet while it is open. */}
        {board === undefined || (companion === "phone" && editor?.kind === "diagram") ? null : (
          <ToolStrip
            active={TOOL_GLYPH[tool]}
            badges={{ comment: drafts.length }}
            {...(companion === "phone" ? { tools: PHONE_TOOLS.map((candidate) => TOOL_GLYPH[candidate]), bottom: stripBottom } : {})}
            touch={touchUi}
            keys={keys && !touchUi}
            redo={companion !== "phone"}
            {...(companion === undefined ? {} : { companion })}
            colour={SWATCH_OF[color]}
            coloursOpen={coloursOpen}
            canUndo={history.undo.length > 0}
            canRedo={history.redo.length > 0}
            onPick={(name) => pickTool(TOOL_OF_GLYPH[name])}
            onUndo={undo}
            onRedo={redo}
            onColour={() => setColoursOpen((open) => !open)}
            onPickColour={(name) => {
              setColor(COLOR_OF_SWATCH[name])
              setColoursOpen(false)
            }}
          />
        )}
        {refusal === undefined ? null : <Toast>{refusal}</Toast>}
      </div>
      {/* The Pencil probe (BD-42), under `?probe=pen` alone: a card over the
          sheet's corner that takes no input and prints what the window
          received; the board beneath is as it is. */}
      {probing ? <PenProbe {...(probeFrames === undefined ? {} : { frames: probeFrames })} /> : null}
      {/* The 'new window' zone along the app's edge while the boards island
          is carried there (h4 detach): the drag stays inside the app. */}
      {edge === null ? null : (
        <div
          aria-hidden="true"
          data-new-window-zone={edge}
          className="pointer-events-none fixed z-[25] flex items-center justify-center bg-[color-mix(in_srgb,var(--color-accent)_18%,transparent)]"
          style={edgeBandOf(edge, { width: window.innerWidth, height: window.innerHeight })}
        >
          <span className="rounded-press bg-ink px-2 py-1 text-meta text-paper">New window</span>
        </div>
      )}
    </section>
  )
}

export { isLineKind }
