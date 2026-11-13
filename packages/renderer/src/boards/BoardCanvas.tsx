import { drawingLayers } from "./drawing-layer"
import { RefusalToast } from "./RefusalToast"
import { usePageCaptures } from "./page-capture"
import { dragRegion, type RegionDrag } from "./region-drag"
import { boardAnchorParts, boardPageOrigin, lineAnchorPages, pageIds, sameElementAnchor, type BoardAnchorMeasure, type BoardPageMeasure } from "../../../boards/src/board-anchors"

import { elementBoxIn, HtmlShape, PagePicture, PLAIN_GOES, type HtmlElementTarget, type PageDiagrams, type HtmlFrame, type HtmlShapeHooks } from "./HtmlShape"
import { browserPageFrames, type PageFrames, type PageHit, type PageRegion, type PageLabelEdit, type PageSubmitField } from "./page-bridge"
import { askOpeningOf, askSubmissionOf } from "./asks-answer"
import { MACHINE_FILE_UNOPENABLE, openMachineFileLink } from "../platform/machine-file-links"
import { openExternalHref } from "../platform/external-links"
import { ASKS_WIDGET_CHANGED, ASKS_WIDGET_SHAPE } from "../../../protocol/src/session-ask"
import { wheelPixels, ZOOM_PER_100PX } from "./board-wheel"
import { CommentBar, CommentComposer, CommentPanel, CommentPins, panelReserveOf, type CommentNames, type PinView } from "./BoardComments"
import { sentWords } from "./draft-counts"
import { useCommentOutbox } from "./comment-outboxes"
import { boxOf, PIN_PX, PIN_STEP_PX, PIN_STEP_TOUCH_PX, pinAnchor, spreadPins, targetDetail, targetLabel } from "./board-comment-layout"
import { strokeHaloOf } from "./bind-halo"
import type { BoardComment, BoardCommentState, BoardCommentTarget } from "../../../boards/src/board-comments"
import { boardArrowLabel, boardShapeBounds } from "../../../boards/src/board-layout"
import { Fragment, memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react"
import { flushSync } from "react-dom"

import { BoardGo, BoardSteps, type BoardGoHow, type BoardGoMark } from "../../../kit/src/board"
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
import { paddedBox, useBoardFocus } from "./use-board-focus"
import { BoardNotes, type AnchoredNote, type BoardNote } from "./BoardNotes"
import { useBoardPlaces } from "./board-places-port"
import { placeOfTarget, type BoardPlace } from "./board-places"
import { boardRefKey, boardRefOf, holderKey, holderOfTarget, sameHolder } from "../../../boards/src/board-holder"
import { heldIn, linkStandingOf, sessionNameOf, staleRefusal, type BoardsHeld, type LinkStanding } from "./board-link-standing"
import { useLinkHistory } from "./use-link-history"

import {
  decodeBoardShape,
  type BoardPlacement,
  boardElementSelector,
  shiftBoardShape,
  transformBoardShape,
  freeBoardShape,
  type BoardElementAnchor,
  BOARD_PATH_WIDTH_DEFAULT,
  BOARD_MAX_MERMAID_CHARS,
  BOARD_PATH_WIDTH_MAX,
  isBoxKind,
  isLineKind,
  linkedBoard,
  linkedSession,
  linkOp,
  type BoardLink,
  renderedArrowRoute,
  type BoardAnchor,
  type BoardColor,
  type BoardFileSource,
  type BoardPoint,
  type BoardRecord,
  type BoardShape,
  type BoardTarget,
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
import { besideThisWindow, TAB_DRAG_SLOP_PX } from "./own-window"
import { nextBoardName, selectorOf, startBoard } from "./board-commands"
import { useMintId } from "../platform/ids"
import { useTimers } from "../../../kit/src/clock"
import { useNow } from "../shell/clock"
import { applyOpsLocally, boardPainter, type PendingPatch } from "./apply-ops"
import { boardLineDrawing } from "../../../boards/src/board-line-ends"
import { EndsControl, endsModelOf, LineHeads, setEndsOps, swapEndsOps, toggleDashOps } from "./line-ends"
import { BoardViewerChips } from "./BoardHands"
import { useBoardPresence } from "./presence"
import { probeFromSearch, type ProbeMode } from "./pen-probe"
import { PenProbe, type ProbeFrames } from "./PenProbe"
import { animationFrame, frameRouter, liveBoardOf, type ArrowRouter, type FrameRequest } from "./live-edit"
import { routeArrow as routeArrowAmong } from "../../../boards/src/board-route"
import type { BoardCompanion } from "../../../kit/src/screen"
import { ownerSessionIdOf } from "../stations/owned-station"
import { fitLine, glanceOf, sessionStateWord, type Glance } from "./glance"
import { LinkPicker } from "./LinkPicker"
import { DiagramCache } from "./diagram-cache"
import { useDiagramTheme } from "./diagram-appearance"
import { isDoubleTap, type Tap } from "./double-tap"
import { mermaidRenderer, SOURCE_TOO_LONG, type DiagramRenderer } from "./mermaid-render"
import { DIAGRAM_EMPTY_REFUSAL, DIAGRAM_SHEET_SHARE, diagramPanelPlace, MermaidEditor, type DiagramEditorPlace } from "./MermaidEditor"
import { diagramErrorLine, MermaidFace, useDiagram, type DiagramSurface } from "./MermaidShape"
import { boxesTouch, pageShowings, shownBox, type PageShowing } from "./on-screen"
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
  hitShape,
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

export const ZOOM_MIN = 0.1
export const ZOOM_MAX = 10
export { ZOOM_PER_100PX } from "./board-wheel"
export { paddedBox }
const FIT_MARGIN_PX = 40
const FIT_ZOOM_MAX = 1
export const BOARD_FALLBACK_VIEWPORT = { width: 800, height: 600 }
type HandleHand = "fine" | "coarse"
const HANDLE_PX: Readonly<Record<HandleHand, number>> = { fine: 7, coarse: 12 }
const HANDLE_HIT_PX: Readonly<Record<HandleHand, number>> = { fine: 24, coarse: 44 }
const firstHandleHand = (): HandleHand =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches ? "coarse" : "fine"
const CLICK_SLOP_PX = 3
const ISLAND_MARGIN_PX = 8
const ISLAND_GAP_PX = 16
const DRAWING_TOOLS: ReadonlySet<Tool> = new Set<Tool>(["rect", "diamond", "ellipse", "arrow", "line", "path", "smart", "text"])
const INK_TOOLS: ReadonlySet<Tool> = new Set<Tool>(["path", "smart", "eraser"])
const ISLAND_PALETTE_RESERVE_PX = 72
const ISLAND_GUESS = { width: 320, height: 32 }

export const TEXT_SIZE_PX: Record<BoardTextSize, number> = BOARD_TEXT_SIZE_PX
const LINE_OF = BOARD_TEXT_LINE_OF
const LABEL_LINE_PX = LINE_OF(TEXT_SIZE_PX.s)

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
const WASH_OF: Record<BoardColor, string> = {
  ink: "fill-board-ink/12",
  accent: "fill-board-accent/12",
  green: "fill-board-green/12",
  amber: "fill-board-amber/12",
  brick: "fill-board-brick/12",
  muted: "fill-board-muted/12",
}
const colorOf = (shape: BoardShape): BoardColor => shape.color ?? "ink"
const isWashed = (shape: BoardShape): boolean => shape.kind === "rect" && shape.fill === "wash"
const outlineOf = (shape: BoardShape): BoardColor => (isWashed(shape) ? "ink" : colorOf(shape))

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

export type Camera = { readonly x: number; readonly y: number; readonly scale: number }

export { newBoardId, nextBoardName, selectorOf, startBoard } from "./board-commands"

const EMPTY_BOARD: BoardRecord = { revision: 0, shapes: [] }
const NO_COMMENTS: readonly BoardComment[] = []
const NO_BOARDS: Readonly<Record<string, BoardRecord>> = {}

const holderName = (address: BoardAddress, session: TendBoardSession | undefined, stations: readonly TendBoardStation[]): string => {
  if (!("session" in address)) return stations.find((candidate) => candidate.id === address.station)?.title ?? address.station
  if (session === undefined) return address.session
  return sessionNameOf(session)
}
const boardFrom = (boards: Readonly<Record<string, BoardRecord>>, id: string): BoardRecord | undefined =>
  Object.hasOwn(boards, id) ? boards[id] : undefined

export { sessionStateWord }

const GLANCE_DOT_R = 3
const GLANCE_GAP = 5


type Box = { x: number; y: number; w: number; h: number }

const standsAlone = (shape: BoardShape): boolean => !isLineKind(shape.kind) && shape.kind !== "path"

type RingMark = { readonly "data-board-focus": string } | { readonly "data-board-noted": string }

function PaddedRing({ box, scale, stroke, mark }: { readonly box: Box; readonly scale: number; readonly stroke: number; readonly mark: RingMark }) {
  return (
    <rect
      {...mark}
      x={box.x - 4 / scale}
      y={box.y - 4 / scale}
      width={box.w + 8 / scale}
      height={box.h + 8 / scale}
      rx={4 / scale}
      strokeWidth={stroke / scale}
      className="pointer-events-none fill-none stroke-board-selection"
    />
  )
}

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

export const arrowRoute = (
  shape: Extract<BoardShape, { kind: "arrow" | "line" }>,
  byId: ReadonlyMap<string, BoardShape>,
): BoardPoint[] | undefined => {
  const ends = arrowEnds(shape, byId)
  if (ends === undefined) return undefined
  return renderedArrowRoute(shape, ends.from, ends.to)
}

export const boundsOf = (shapes: readonly BoardShape[], board: readonly BoardShape[] = shapes): Box | undefined => boundsIn(shapes, board, new Map(board.map(shape => [shape.id, shape])))

const boundsIn = (shapes: readonly BoardShape[], board: readonly BoardShape[], byId: ReadonlyMap<string, BoardShape>): Box | undefined => {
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
  const floor = room.height - size.height - ISLAND_MARGIN_PX - ISLAND_PALETTE_RESERVE_PX
  y = Math.max(ISLAND_MARGIN_PX, Math.min(floor, y))
  return { left, top: y, narrow, maxWidth }
}

export const fitCamera = (
  shapes: readonly BoardShape[],
  viewport: { width: number; height: number },
): Camera => {
  const box = boundsOf(shapes)
  if (box === undefined) return { x: 0, y: 0, scale: 1 }
  return frameCamera(box, viewport, "both")
}

export const frameCamera = (
  box: Box,
  viewport: { width: number; height: number },
  sides: "both" | "width",
): Camera => {
  const room = {
    width: Math.max(1, viewport.width - FIT_MARGIN_PX * 2),
    height: Math.max(1, viewport.height - FIT_MARGIN_PX * 2),
  }
  const fit = Math.min(
    box.w > 0 ? room.width / box.w : FIT_ZOOM_MAX,
    sides === "both" && box.h > 0 ? room.height / box.h : FIT_ZOOM_MAX,
  )
  const scale = Math.min(FIT_ZOOM_MAX, Math.max(ZOOM_MIN, fit))
  const isTaller = sides === "width" && box.h * scale > room.height
  return {
    scale,
    x: (viewport.width - box.w * scale) / 2 - box.x * scale,
    y: isTaller ? FIT_MARGIN_PX - box.y * scale : (viewport.height - box.h * scale) / 2 - box.y * scale,
  }
}

export const widthCamera = (
  shapes: readonly BoardShape[],
  viewport: { width: number; height: number },
): Camera => {
  const box = boundsOf(shapes)
  if (box === undefined) return { x: 0, y: 0, scale: 1 }
  return frameCamera(box, viewport, "width")
}

export type CameraFit = "whole" | "width"

const CAMERA_OF_FIT: Record<CameraFit, typeof fitCamera> = { whole: fitCamera, width: widthCamera }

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



type PressureSum = { sum: number; count: number }

const NO_PRESSURE: PressureSum = { sum: 0, count: 0 }

const NO_SESSIONS: ReadonlySet<string> = new Set()

const pressed = (held: PressureSum, pressure: number): PressureSum =>
  Number.isFinite(pressure) && pressure > 0
    ? { sum: held.sum + pressure, count: held.count + 1 }
    : held

export const pathWidthOfSum = ({ sum, count }: PressureSum): number | undefined => {
  if (count === 0) return undefined
  const mean = sum / count
  const width = Math.round(Math.min(BOARD_PATH_WIDTH_MAX, Math.max(0.5, mean * 2 * BOARD_PATH_WIDTH_DEFAULT)) * 100) / 100
  return width === BOARD_PATH_WIDTH_DEFAULT ? undefined : width
}

export const pathWidthOf = (pressures: readonly number[]): number | undefined =>
  pathWidthOfSum(pressures.reduce(pressed, NO_PRESSURE))

const pressureOf = (event: { pressure?: number }): number =>
  typeof event.pressure === "number" && Number.isFinite(event.pressure) ? event.pressure : 0.5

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
    case "html":
    case "file":
    case "mermaid":
      return undefined
  }
}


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
  failed: "fill-red stroke-red",
  resting: null,
  gone: null,
}
const GLANCE_TEXT = "fill-muted font-mono font-semibold stroke-none"

const GlanceDot = ({ tone, x, y, stroke }: { readonly tone: Glance["tone"]; readonly x: number; readonly y: number; readonly stroke: string }) => {
  const look = DOT_OF[tone]
  if (look === null) return null
  return <circle className={`${look} ${stroke}`} cx={x} cy={y} r={GLANCE_DOT_R} />
}

const GlanceMark = ({
  shapeId,
  units,
  glance,
  text,
  x,
  y,
  anchor,
  onOpen,
}: {
  readonly shapeId: string
  readonly units: number
  readonly glance: Glance
  readonly text: string
  readonly x: number
  readonly y: number
  readonly anchor: "start" | "middle"
  readonly onOpen?: () => void
}) => {
  const textWidth = text.length * 6.3 * units
  const total = (GLANCE_DOT_R * 2 + GLANCE_GAP) * units + textWidth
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
      <text x={left + GLANCE_DOT_R * 2 + GLANCE_GAP} y={y} textAnchor="start" dominantBaseline="middle" className={GLANCE_TEXT} style={{ fontSize: 10.5 * units }}>
        {text}
      </text>
    </g>
  )
}

const CARD_PAD_X = BOARD_LINK_TITLE.insetX
const CARD_PAD_Y = BOARD_LINK_TITLE.insetY
const CARD_TITLE_PX = BOARD_LINK_TITLE.px
const CARD_NAME_PX = 12
const CARD_STATE_PX = 11.5
const CARD_HAND_PX = 12.5
const CARD_LINE = (px: number): number => Math.round(px * 1.4 * 10) / 10
const SANS_EM = 0.6
const sansWidth = (text: string, px: number): number => text.length * px * SANS_EM
const cutTo = (text: string, px: number, room: number): string => fitLine(text, Math.max(0, (room * 6.3) / (px * SANS_EM)))

type CardFace = { readonly width: number; readonly effort: boolean }
type CardLine = { readonly kind: "title" | "name" | "subtitle" | "state" | "hand"; readonly text: string; readonly px: number; readonly gap: number; readonly face?: CardFace }

const CARD_FACE_GAP = 6
const CARD_FACE_MIN_W = 28
const CARD_OPEN_W = 11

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
  if (glance.name.length > 0) lines.push({ kind: "name", text: cutTo(glance.name, CARD_NAME_PX, room), px: CARD_NAME_PX, gap: 2 })
  if (glance.subtitle !== undefined) lines.push({ kind: "subtitle", text: cutTo(glance.subtitle, CARD_NAME_PX, room), px: CARD_NAME_PX, gap: 2 })
  const state = stateRow(glance, room)
  lines.push({ kind: "state", text: state.text, px: CARD_STATE_PX, gap: 3, ...(state.face === undefined ? {} : { face: state.face }) })
  if (glance.hand !== undefined) lines.push({ kind: "hand", text: cutTo(glance.hand, CARD_HAND_PX, room), px: CARD_HAND_PX, gap: 4 })
  const height = (held: readonly CardLine[]) => held.reduce((sum, line) => sum + CARD_LINE(line.px) + line.gap, 0)
  const room_ = box.h - CARD_PAD_Y * 2
  let held: CardLine[] = lines
  const drop = (kind: CardLine["kind"]) => {
    const at = held.map((line) => line.kind).lastIndexOf(kind)
    if (at !== -1) held = [...held.slice(0, at), ...held.slice(at + 1)]
  }
  if (height(held) > room_) drop("hand")
  if (height(held) > room_) drop("subtitle")
  if (height(held) > room_) drop(glance.gone ? "state" : "name")
  while (height(held) > room_ && held.filter((line) => line.kind === "title").length > 1) drop("title")
  return held
}

const CardProgram = ({ glance, face, x, mid, height, px }: { readonly glance: Glance; readonly face: CardFace; readonly x: number; readonly mid: number; readonly height: number; readonly px: number }) => (
  <foreignObject data-card="program" x={x} y={mid - height / 2} width={face.width} height={height} style={{ pointerEvents: "none" }}>
    <div className="flex font-sans text-muted" style={{ fontSize: px, lineHeight: `${height}px` }}>
      <ProgramFace program={glance.program!} label={glance.programLabel} icon={glance.programIcon} model={glance.model} effort={face.effort ? glance.effort : undefined} size={px} className="max-w-full" />
    </div>
  </foreignObject>
)

const EXTERNAL_PATH = "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"

const LinkedCard = ({
  editing = false,
  shape,
  units,
  glance,
  fill,
  open = false,
  onOpen,
}: {
  readonly editing?: boolean
  readonly shape: Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>
  readonly units: number
  readonly glance: Glance
  readonly fill: string
  readonly open?: boolean
  readonly onOpen?: (event: { readonly metaKey?: boolean; readonly ctrlKey?: boolean }) => void
}) => {
  const title = boxTextLines({ ...shape, w: shape.w / units, h: shape.h / units })
  const lines = cardLines(title, glance, { x: shape.x, y: shape.y, w: shape.w / units, h: shape.h / units })
  let y = shape.y + CARD_PAD_Y * units
  const left = shape.x + CARD_PAD_X * units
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
        const height = CARD_LINE(line.px) * units
        y += line.gap * units
        const mid = y + height / 2
        y += height
        if (editing && line.kind === "title") return null
        if (line.kind === "state") {
          return (
            <g key={index} data-card={line.kind}>
              <GlanceDot tone={glance.tone} x={left + GLANCE_DOT_R} y={mid} stroke="stroke-[1.5]" />
              <text x={left + (GLANCE_DOT_R * 2 + GLANCE_GAP) * units} y={mid} dominantBaseline="middle" className="fill-muted font-sans stroke-none" style={{ fontSize: line.px * units }}>
                {line.text}
              </text>
              {line.face === undefined ? null : <CardProgram glance={glance} face={{ ...line.face, width: line.face.width * units }} x={left + (GLANCE_DOT_R * 2 + GLANCE_GAP) * units + (sansWidth(line.text, line.px) + CARD_FACE_GAP) * units} mid={mid} height={height} px={line.px * units} />}
              {
}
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
          <text key={index} data-card={line.kind} x={left} y={mid} dominantBaseline="middle" className={className} xmlSpace="preserve" style={{ fontSize: line.px * units, whiteSpace: "pre", tabSize: 4 }}>
            {line.text}
          </text>
        )
      })}
    </g>
  )
}

const targetKey = (to: BoardTarget): string => `${boardRefKey(boardRefOf(to))}/${to.shape ?? ""}`

const goMarkOf = (to: BoardTarget, standing: LinkStanding): BoardGoMark => {
  if (standing.kind === "stale") return { board: to.board, title: `${to.board}${standing.word === null ? "" : ` · ${standing.word}`}`, standing }
  return {
    board: standing.board,
    title: [standing.board, standing.holder, ...(standing.shape === null ? [] : [standing.shape])].join(" · "),
    standing,
  }
}

const sessionKey = (session: string): string => `session ${session}`

const sessionGoMarkOf = (sessionId: string, session: TendBoardSession | undefined): BoardGoMark => {
  if (session === undefined) return { board: sessionId, title: `${sessionId} · Gone`, standing: { kind: "stale", word: "Gone" } }
  const name = session.displayName.length > 0 ? session.displayName : session.id
  return { board: name, title: name, standing: { kind: "live" } }
}

const sameMark = (a: BoardGoMark, b: BoardGoMark): boolean =>
  a.board === b.board && a.title === b.title && a.standing.kind === b.standing.kind

const GO_INSET = 3
const GO_SIZE = 20
const GO_STALE_W = 76

const GoCorner = ({ shape, mark, onGo }: { readonly shape: Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>; readonly mark: BoardGoMark; readonly onGo: (how: BoardGoHow) => void }) => {
  const width = mark.standing.kind === "stale" && mark.standing.word !== null ? GO_STALE_W : GO_SIZE
  const right = Math.max(shape.x, shape.x + shape.w) - GO_INSET
  return (
    <foreignObject data-board-go-corner={shape.id} x={right - width} y={Math.min(shape.y, shape.y + shape.h) + GO_INSET} width={width} height={GO_SIZE} className="overflow-visible">
      <div className="flex h-full w-full items-start justify-end">
        <BoardGo mark={mark} onGo={onGo} />
      </div>
    </foreignObject>
  )
}

const FILE_CARD_NAME_PX = 11
const FILE_CARD_SOURCE_PX = 11.5
const FILE_CARD_HEAD_H = 26

export const fileCardTitle = (shape: Extract<BoardShape, { kind: "file" }>): string =>
  shape.range === undefined ? shape.source.path : `${shape.source.path}:${shape.range.from}–${shape.range.to}`

export const fileCardName = (shape: Extract<BoardShape, { kind: "file" }>): string =>
  shape.source.path.slice(shape.source.path.lastIndexOf("/") + 1)

const fileCardLines = (shape: Extract<BoardShape, { kind: "file" }>): string | null =>
  shape.range === undefined
    ? null
    : shape.range.from === shape.range.to
      ? `line ${shape.range.from}`
      : `lines ${shape.range.from}–${shape.range.to}`

export const fileCardWhere = (shape: Extract<BoardShape, { kind: "file" }>): string => {
  const slash = shape.source.path.lastIndexOf("/")
  const directory = slash === -1 ? "" : shape.source.path.slice(0, slash)
  return `${shape.source.machine} · ${directory === "" ? shape.source.root : `${shape.source.root}/${directory}`}`
}

const tailTo = (text: string, px: number, room: number): string => {
  const budget = Math.max(1, Math.floor(room / (px * 0.6)))
  return text.length <= budget ? text : `…${text.slice(text.length - budget + 1)}`
}

export type CardReach = "here" | "away" | "gone"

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
  const name = tailTo(fileCardName(shape), FILE_CARD_NAME_PX, Math.max(0, room - (lines === null ? 0 : (lines.length + 2) * FILE_CARD_NAME_PX * 0.6)))
  const where = fileCardWhere(shape)
  const source = cutTo(reach === "here" ? where : `${REACH_WORD[reach]} · ${where}`, FILE_CARD_SOURCE_PX * 0.9, room)
  const left = shape.x + CARD_PAD_X
  const head = Math.min(FILE_CARD_HEAD_H, shape.h)
  const body = shape.h - head
  return (
    <g data-file-card={shape.id} {...(reach === "here" ? {} : { "data-file-card-reach": reach })}>
      {
}
      <title>
        {`${shape.source.machine} · ${shape.source.root}/${fileCardTitle(shape)}`}
        {reach === "here" ? "" : ` — ${REACH_WORD[reach]}`}
      </title>
      {


}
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

const rectRadiusOf = (shape: Extract<BoardShape, { kind: "rect" }>, glance: Glance | undefined): number => {
  if (shape.corners === "square") return 0
  return glance === undefined ? 6 : 8
}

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

const cardOpening = (openable: boolean, label: string) =>
  openable ? { role: "link", "aria-label": label } : {}

const placeable = (at: { x: number; y: number }): boolean => Number.isFinite(at.x) && Number.isFinite(at.y)

const shapeOfCard = (id: string, card: CarriedCard, at: { x: number; y: number }, box: { w: number; h: number }): BoardShape => ({
  id,
  kind: "file",
  ...at,
  ...box,
  source: card.source,
  ...(card.range === undefined ? {} : { range: card.range }),
  ...(card.revision === undefined ? {} : { revision: card.revision }),
})

const attachment = (shape: BoardShape | BoardAnchor): { anchor: BoardElementAnchor; placement: BoardPlacement | undefined } | undefined => {
  if (typeof shape === "string" || shape.anchor === undefined) return undefined
  return { anchor: shape.anchor, placement: "placement" in shape ? shape.placement : undefined }
}

const anchorBox = (anchor: BoardElementAnchor, board: BoardRecord, frames: ReadonlyMap<string, HtmlFrame>): Box | undefined => {
  const page = board.shapes.find(shape => shape.id === anchor.page && shape.kind === "html")
  if (page === undefined || page.kind !== "html") return undefined
  const box = frames.get(page.id)?.locate(boardElementSelector(anchor.element))
  if (box === undefined) return undefined
  const at = boardPageOrigin(board, page.id, new Set())
  const clip = box.region?.clip ?? box
  return { x: at.x + clip.x, y: at.y + clip.y, w: clip.w, h: clip.h }
}

const anchorOrigin = (at: { anchor: BoardElementAnchor; placement: BoardPlacement | undefined }, board: BoardRecord, frames: ReadonlyMap<string, HtmlFrame>): BoardPoint => {
  const box = frames.get(at.anchor.page)?.locate(boardElementSelector(at.anchor.element))
  const page = boardPageOrigin(board, at.anchor.page, new Set())
  if (box !== undefined) {
    const origin = box.region?.origin ?? box
    return { x: page.x + origin.x, y: page.y + origin.y }
  }
  if (at.placement !== undefined) return { x: page.x + at.placement.x, y: page.y + at.placement.y }
  return page
}

const anchorPaintOrder = (shapes: readonly BoardShape[]): BoardShape[] => {
  const shown: BoardShape[] = []
  const seen = new Set<string>()
  const byId = new Map(shapes.map(shape => [shape.id, shape]))
  const place = (shape: BoardShape) => {
    if (seen.has(shape.id)) return
    seen.add(shape.id)
    const page = shape.anchor === undefined ? undefined : byId.get(shape.anchor.page)
    if (page !== undefined) place(page)
    shown.push(shape)
  }
  for (const shape of shapes) place(shape)
  return shown
}

const anchorUnits = (at: { anchor: BoardElementAnchor; placement: BoardPlacement | undefined }, frames: ReadonlyMap<string, HtmlFrame>): number => frames.get(at.anchor.page)?.locate(boardElementSelector(at.anchor.element))?.region?.scale ?? at.placement?.scale ?? 1

export const anchoredBoard = (board: BoardRecord, frames: ReadonlyMap<string, HtmlFrame>): BoardRecord => {
  const shapes = anchorPaintOrder(board.shapes).map(shape => {
    const at = attachment(shape)
    const shown = at === undefined ? shape : transformBoardShape(shape, anchorOrigin(at, board, frames), anchorUnits(at, frames))
    if ((shown.kind !== "arrow" && shown.kind !== "line") || (shape.kind !== "arrow" && shape.kind !== "line")) return shown
    const endpoint = (raw: BoardAnchor, placed: BoardAnchor): BoardAnchor => {
      const held = attachment(raw)
      if (typeof raw === "string" || held === undefined) return placed
      const origin = anchorOrigin(held, board, frames)
      const units = anchorUnits(held, frames)
      return { ...raw, x: raw.x * units + origin.x, y: raw.y * units + origin.y }
    }
    return { ...shown, from: endpoint(shape.from, shown.from), to: endpoint(shape.to, shown.to) }
  })
  return { ...board, shapes: shapes.map(shape => {
    if (shape.kind !== "arrow" || shape.anchor !== undefined || shape.route !== "auto") return shape
    const pages = lineAnchorPages(shape, shapes)
    if (pages.size === 0) return shape
    const points = routeArrowAmong(shape, shapes.filter(shape => shape.kind !== "html" || !pages.has(shape.id)))
    return points === undefined ? shape : { ...shape, points }
  }) }
}

export const anchoredEdits = (ops: readonly BoardOp[], board: BoardRecord, frames: ReadonlyMap<string, HtmlFrame>): BoardOp[] => {
  const local = (shape: BoardShape, anchor: BoardElementAnchor): BoardShape => {
    const at = { anchor, placement: shape.placement }
    const origin = anchorOrigin(at, board, frames)
    const units = anchorUnits(at, frames)
    return transformBoardShape(shape, { x: -origin.x / units, y: -origin.y / units }, 1 / units)
  }
  return ops.map(op => {
    if (op.op === "add" || op.op === "replace") {
      let stored = op.shape.anchor === undefined ? op.shape : local(op.shape, op.shape.anchor)
      if ((stored.kind === "arrow" || stored.kind === "line") && (op.shape.kind === "arrow" || op.shape.kind === "line")) {
        const endpoint = (point: BoardAnchor): BoardAnchor => {
          if (typeof point === "string" || point.anchor === undefined) return point
          const origin = anchorOrigin({ anchor: point.anchor, placement: point.placement }, board, frames)
          const units = anchorUnits({ anchor: point.anchor, placement: point.placement }, frames)
          return { ...point, x: (point.x - origin.x) / units, y: (point.y - origin.y) / units }
        }
        stored = { ...stored, from: endpoint(op.shape.from), to: endpoint(op.shape.to) }
      }
      return { ...op, shape: stored }
    }
    if (op.op !== "set") return op
    const shape = board.shapes.find(shape => shape.id === op.id)
    if (shape === undefined) return op
    const fields: Record<string, unknown> = { ...op.fields }
    const shown = anchoredBoard(board, frames).shapes.find(held => held.id === shape.id)!
    const at = attachment(shape)
    const geometryKeys = ["x", "y", "w", "h", "wrapWidth", "points", "from", "to"]
    if (at !== undefined && geometryKeys.some(key => key in fields)) {
      const moved = decodeBoardShape({ ...shown, ...fields }, "moving shape", reason => { throw new Error(reason) })
      const box = boundsOf([moved], anchoredBoard(board, frames).shapes)
      const region = anchorBox(at.anchor, board, frames)
      const inside = box === undefined || region === undefined || (box.x + box.w / 2 >= region.x && box.x + box.w / 2 <= region.x + region.w && box.y + box.h / 2 >= region.y && box.y + box.h / 2 <= region.y + region.h)
      if (inside) {
        const stored = local(moved, at.anchor)
        for (const key of geometryKeys) if (key in fields && key in stored) fields[key] = Reflect.get(stored, key)
      } else {
        fields.anchor = null
        for (const key of geometryKeys) if (key in moved) fields[key] = Reflect.get(moved, key)
        if (shape.kind === "arrow" || shape.kind === "line") {
          for (const part of ["from", "to"] as const) {
            const raw = shape[part]
            if (!(part in op.fields) && typeof raw !== "string" && raw.anchor !== undefined) fields[part] = raw
          }
        }
      }
    }
    if (shape.kind === "arrow" || shape.kind === "line") {
      for (const part of ["from", "to"] as const) {
        const raw = shape[part]
        const edited = op.fields[part]
        if (typeof raw !== "string" && raw.anchor !== undefined && typeof edited === "object" && edited !== null && "x" in edited && "y" in edited && typeof edited.x === "number" && typeof edited.y === "number") {
          const origin = anchorOrigin({ anchor: raw.anchor, placement: raw.placement }, board, frames)
          const box = anchorBox(raw.anchor, board, frames)
          const inside = box !== undefined && edited.x >= box.x && edited.x <= box.x + box.w && edited.y >= box.y && edited.y <= box.y + box.h
          const units = anchorUnits({ anchor: raw.anchor, placement: raw.placement }, frames)
          fields[part] = inside ? { ...raw, x: (edited.x - origin.x) / units, y: (edited.y - origin.y) / units } : { x: edited.x, y: edited.y }
          if (!inside && shape.anchor !== undefined && (shown.kind === "arrow" || shown.kind === "line")) {
            fields.anchor = null
            const other = part === "from" ? "to" : "from"
            const held = shape[other]
            fields[other] = typeof held !== "string" && held.anchor !== undefined ? held : shown[other]
            if (shown.kind === "arrow" && shown.points !== undefined) fields.points = shown.points
          }
        }
      }
    }
    return { ...op, fields }
  })
}

export const anchorDrawing = async (shape: BoardShape, board: BoardRecord, frames: ReadonlyMap<string, HtmlFrame>, quote: (anchor: BoardElementAnchor, element: HtmlElementTarget) => void): Promise<BoardShape> => {
  const pick = async (at: BoardPoint) => {
    for (const page of [...board.shapes].reverse()) {
      if (page.kind === "html" && at.x >= page.x && at.x <= page.x + page.w && at.y >= page.y && at.y <= page.y + page.h) {
        const found = await frames.get(page.id)?.anchorAt({ x: at.x - page.x, y: at.y - page.y })
        if (found !== null && found !== undefined) {
          const anchor = { page: page.id, element: found.element }
          quote(anchor, { selector: boardElementSelector(found.element), text: found.text, box: { x: found.box.x, y: found.box.y, w: found.box.w, h: found.box.h } })
          return { anchor, placement: { x: (found.box.region?.stored ?? found.box).x, y: (found.box.region?.stored ?? found.box).y, scale: 1 }, page }
        }
      }
    }
    return undefined
  }
  if (shape.kind === "arrow" || shape.kind === "line") {
    const endpoint = async (point: BoardAnchor): Promise<BoardAnchor> => {
      if (typeof point === "string") return point
      const found = await pick(point)
      return found === undefined ? point : { ...point, anchor: found.anchor, placement: found.placement }
    }
    const from = await endpoint(shape.from)
    const to = await endpoint(shape.to)
    const a = typeof from === "string" ? board.shapes.find(candidate => candidate.id === from)?.anchor : from.anchor
    const b = typeof to === "string" ? board.shapes.find(candidate => candidate.id === to)?.anchor : to.anchor
    if (a !== undefined && b !== undefined && sameElementAnchor(a, b)) return { ...shape, from, to, anchor: a }
    return { ...shape, from, to }
  }
  if (shape.kind === "file" || shape.kind === "html" || shape.kind === "mermaid" || shape.anchor !== undefined) return shape
  const bounds = boundsOf([shape], board.shapes)
  if (bounds === undefined) return shape
  const found = await pick({ x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 })
  return found === undefined ? shape : { ...shape, anchor: found.anchor, placement: found.placement }
}

export type SentPageHeight = { readonly html: string; readonly h: number }

export const pageHeightMeasurements = (board: BoardRecord, heights: ReadonlyMap<string, number>, sent: ReadonlyMap<string, SentPageHeight>): { readonly measure: BoardPageMeasure; readonly html: string }[] => board.shapes.flatMap((shape) => {
  const measured = heights.get(shape.id)
  if (shape.kind !== "html" || measured === undefined || measured <= 0) return []
  const h = Math.ceil(measured)
  const already = sent.get(shape.id)
  return h === shape.h || (already?.h === h && already.html === shape.html) ? [] : [{ measure: { id: shape.id, part: "height", h }, html: shape.html }]
})

export const anchorMeasurements = (board: BoardRecord, frames: ReadonlyMap<string, HtmlFrame>): BoardAnchorMeasure[] => board.shapes.flatMap(shape => boardAnchorParts(shape).flatMap(({ part, value }) => {
  if (value.anchor === undefined) return []
  const frame = frames.get(value.anchor.page)
  const selector = boardElementSelector(value.anchor.element)
  const box = frame?.locate(selector)
  if (frame === undefined || !frame.measures(selector)) return []
  if (box === undefined) {
    const page = board.shapes.find(candidate => candidate.id === value.anchor.page && candidate.kind === "html")
    if (page?.kind === "html" && pageIds(page.html).has(value.anchor.element)) return []
  }
  const stored = box?.region?.stored ?? box
  const placement = stored === undefined ? value.placement ?? { x: 0, y: 0, scale: 1 } : { x: stored.x, y: stored.y, scale: 1 }
  if (box !== undefined && value.placement?.x === placement.x && value.placement.y === placement.y && value.placement.scale === placement.scale) return []
  return [{ id: shape.id, part, anchor: value.anchor, placement, gone: box === undefined }]
}))

type Painted = { readonly shapes: readonly BoardShape[]; readonly byId: ReadonlyMap<string, BoardShape> }

const paintedOf = (shapes: readonly BoardShape[]): Painted => ({ shapes, byId: new Map(shapes.map((shape) => [shape.id, shape])) })

const NO_SHAPES: readonly BoardShape[] = []

const NO_PAGE_REGIONS: readonly PageRegion[] = []

const NO_PAGE_HITS: readonly PageHit[] = []

const fittedPages = (board: BoardRecord | undefined, heights: ReadonlyMap<string, number>): BoardRecord | undefined => {
  if (board === undefined || !board.shapes.some((shape) => shape.kind === "html" && (heights.get(shape.id) ?? shape.h) !== shape.h)) return board
  return { ...board, shapes: board.shapes.map((shape) => (shape.kind === "html" ? { ...shape, h: heights.get(shape.id) ?? shape.h } : shape)) }
}

export const PAGE_EDGE_PX = 10

export const PAGE_INPUT_SCALE = 0.4

const PageEdge = ({ shape, scale, picking }: { readonly shape: BoardShape & { readonly kind: "html" }; readonly scale: number; readonly picking: boolean }) => {
  const band = PAGE_EDGE_PX / scale
  return <rect data-page-edge={shape.id} x={shape.x - band} y={shape.y - band} width={shape.w + 2 * band} height={shape.h + 2 * band} fill="transparent" pointerEvents="all" className={picking ? "cursor-crosshair" : "cursor-move"} />
}

const arrowRouteAtUnits = (shape: Extract<BoardShape, { kind: "arrow" | "line" }>, byId: ReadonlyMap<string, BoardShape>, units: number): BoardPoint[] | undefined => {
  if (units === 1) return arrowRoute(shape, byId)
  const ends = arrowEnds(shape, byId)
  if (ends === undefined) return undefined
  const natural = transformBoardShape(shape, { x: 0, y: 0 }, 1 / units)
  if (natural.kind !== "arrow" && natural.kind !== "line") throw new Error("Expected a line")
  return renderedArrowRoute(natural, { x: ends.from.x / units, y: ends.from.y / units }, { x: ends.to.x / units, y: ends.to.y / units }).map(at => ({ x: at.x * units, y: at.y * units }))
}

const arrowLabelAtUnits = (shape: Extract<BoardShape, { kind: "arrow" | "line" }>, mid: BoardPoint, shapes: readonly BoardShape[], units: number) => {
  if (units === 1) return boardArrowLabel(shape, mid, shapes)
  const natural = transformBoardShape(shape, { x: 0, y: 0 }, 1 / units)
  if (natural.kind !== "arrow" && natural.kind !== "line") throw new Error("Expected a line")
  const label = boardArrowLabel(natural, { x: mid.x / units, y: mid.y / units }, shapes.filter(shape => shape.kind !== "html").map(shape => transformBoardShape(shape, { x: 0, y: 0 }, 1 / units)))
  const point = (at: BoardPoint) => ({ x: at.x * units, y: at.y * units })
  return { ...label, x: label.x * units, y: label.y * units, width: label.width * units, height: label.height * units, leader: label.leader === undefined ? undefined : { from: point(label.leader.from), to: point(label.leader.to) } }
}

export const hitDrawingShape = (shapes: readonly BoardShape[], at: BoardPoint, ends: PenWorld["ends"], reach: number, unitsOf: (shape: BoardShape) => number): BoardShape | undefined => {
  for (const shape of [...shapes].reverse()) {
    const units = unitsOf(shape)
    if (shape.kind === "text" && units !== 1) {
      const bounds = boardShapeBounds(transformBoardShape(shape, { x: 0, y: 0 }, 1 / units))
      if (bounds !== undefined && at.x >= bounds.x0 * units - reach / 2 && at.x <= bounds.x1 * units + reach / 2 && at.y >= bounds.y0 * units - reach / 2 && at.y <= bounds.y1 * units + reach / 2) return shape
    } else if ((shape.kind === "arrow" || shape.kind === "line") && shape.text) {
      const route = arrowRouteAtUnits(shape, new Map(shapes.map(shape => [shape.id, shape])), units)
      if (route !== undefined) {
        const label = arrowLabelAtUnits(shape, routeMidpoint(route), shapes, units)
        if (at.x >= label.x - label.width / 2 - reach / 2 && at.x <= label.x + label.width / 2 + reach / 2 && at.y >= label.y - label.height / 2 - reach / 2 && at.y <= label.y + label.height / 2 + reach / 2) return shape
      }
      const { text: _text, ...stroke } = shape
      if (hitShape([stroke], at, ends, reach) !== undefined) return shape
    } else if (hitShape([shape], at, ends, reach) !== undefined) return shape
  }
  return undefined
}

const InkLayer = ({ children }: { readonly children: ReactNode }) =>
  <svg viewBox="0 0 1 1" className="absolute left-0 top-0 block size-px overflow-visible">{children}</svg>

const PageLayer = memo(({ shape, showing, hooks }: { readonly shape: Extract<BoardShape, { kind: "html" }>; readonly showing: PageShowing; readonly hooks: HtmlShapeHooks }) =>
  <div data-page-frame={shape.id} className={`pointer-events-none absolute${showing === "hidden" ? " invisible" : ""}`} style={{ left: shape.x, top: shape.y, width: shape.w, height: shape.h }}>
    <PagePicture html={shape.html} title={shape.id} width={shape.w} height={shape.h} diagrams={hooks.diagrams} frames={hooks.frames} pictured={showing === "picture"}>
      <HtmlShape html={shape.html} title={shape.id} {...hooks} />
    </PagePicture>
  </div>)

const Shape = memo(({
  html,
  editing = false,
  shape,
  units,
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
  goes,
  onGo,
}: {
  readonly goes?: BoardGoMark
  readonly onGo?: (shape: BoardShape, how: BoardGoHow) => void
  readonly html?: HtmlShapeHooks
  readonly editing?: boolean
  readonly shape: BoardShape
  readonly units: number
  readonly painted: Painted
  readonly diagram?: DiagramSurface
  readonly selected: boolean
  readonly presence?: boolean
  readonly glance?: Glance
  readonly open?: boolean
  readonly onOpenLinked?: (shape: BoardShape, how: SessionOpening) => void
  readonly openable?: boolean
  readonly reach?: CardReach
  readonly preview?: boolean
  readonly erasing?: boolean
  readonly scale?: number
  readonly pointer?: string
  readonly onPainted?: (id: string) => void
}) => {
  useLayoutEffect(() => {
    onPainted?.(shape.id)
  })
  const { byId } = painted
  const onOpen = onOpenLinked === undefined ? undefined : (event: { readonly metaKey?: boolean; readonly ctrlKey?: boolean }) => onOpenLinked(shape, linkOpeningOf(event))
  const color = colorOf(shape)
  const stroke = STROKE_OF[outlineOf(shape)]
  const fill = FILL_OF[color]
  const common = {
    ...(preview ? { "data-preview": shape.kind } : { "data-shape": shape.id }),
    "data-kind": shape.kind,
    "data-color": color,
    ...(selected ? { "data-selected": presence ? "agent" : "true" } : {}),
    className: `${stroke} stroke-[1.5] fill-none ${preview ? "pointer-events-none" : pointer}${erasing ? " opacity-35" : ""}${
      shape.kind === "path" ? " [pointer-events:stroke]" : ""
    }`,
    style: { strokeWidth: 1.5 * units },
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
      const label = boxTextLines({ ...shape, w: shape.w / units, h: shape.h / units })
      const box = shape.anchor !== undefined && !shape.text?.trim() && glance === undefined ? "fill-none" : "fill-surface"
      return (
        <g {...common}>
          {shape.kind === "rect" ? (
            <>
              <rect className={box} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={rectRadiusOf(shape, glance) * units} />
              {isWashed(shape) ? <rect data-wash="" className={`${WASH_OF[color]} stroke-none`} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={rectRadiusOf(shape, glance) * units} /> : null}
            </>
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
            <Label x={cx} y={cy} lines={editing ? [] : label} fill={fill} px={TEXT_SIZE_PX.s * units} />
          ) : (
            <LinkedCard units={units} editing={editing} shape={shape} glance={glance} fill={fill} open={open} {...(onOpen === undefined ? {} : { onOpen })} />
          )}
          {goes === undefined || onGo === undefined ? null : <GoCorner shape={shape} mark={goes} onGo={(how) => onGo(shape, how)} />}
        </g>
      )
    }
    case "text": {
      const lines = textShapeLines({ ...shape, ...(shape.wrapWidth === undefined ? {} : { wrapWidth: shape.wrapWidth / units }) })
      return (
        <g {...common}>
          {extent === undefined ? null : <SelectionRing box={extent} pad={pad} presence={presence} />}
          <Label
            x={shape.x}
            y={shape.y}
            lines={editing ? [] : lines}
            anchor="start"
            fill={fill}
            px={TEXT_SIZE_PX[shape.size ?? "s"] * units}
            bold={shape.bold === true}
          />
          {glance === undefined ? null : (
            <GlanceMark
              units={units}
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
      const route = arrowRouteAtUnits(shape, byId, units)
      if (route === undefined) return null
      const mid = routeMidpoint(route)
      const label = arrowLabelAtUnits(shape, mid, painted.shapes, units)
      const drawing = boardLineDrawing(shape, route, BOARD_PATH_WIDTH_DEFAULT * units)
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
          <Label x={label.x} y={label.y} lines={!editing && shape.text ? label.lines : []} fill={fill} px={TEXT_SIZE_PX.s * units} halo />
          {glance === undefined ? null : (
            <GlanceMark
              units={units}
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
      return <g {...common}>
        <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} className="fill-surface" />
        {html?.live === true && (selected || html.picking) ? <PageEdge shape={shape} scale={scale} picking={html.picking} /> : null}
        {selected ? <SelectionRing box={shape} pad={pad} presence={presence} /> : null}
      </g>
    case "file":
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
              units={units}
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
            {...(shape.width === undefined ? {} : { style: { strokeWidth: shape.width * units } })}
          />
          {glance === undefined ? null : (
            <GlanceMark
              units={units}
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


export const PHONE_TOOLS: readonly Tool[] = ["select", "hand", "smart", "rect", "arrow", "path", "comment"]

type Editor =
  | { kind: "shape"; id: string; value: string }
  | { kind: "place"; id: string; at: BoardPoint; value: string }
  | { kind: "tab"; board: string; value: string }
  | { kind: "diagram"; id: string; value: string; shown: string; refusal?: string }

export const DIAGRAM_DRAFT_MS = 300

export const CAMERA_SETTLE_MS = 160

const overscanOf = (camera: Camera, viewport: { readonly width: number; readonly height: number }) => ({
  camera: { x: camera.x + viewport.width, y: camera.y + viewport.height, scale: camera.scale },
  viewport: { width: 3 * viewport.width, height: 3 * viewport.height },
})

const cameraTransformOf = (camera: Camera): string => `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`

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

type Composer =
  | { readonly kind: "new"; readonly target: BoardCommentTarget; readonly board: string }
  | { readonly kind: "open"; readonly id: string; readonly board: string }

const hasOwnWords = (shape: BoardShape): shape is Exclude<BoardShape, { kind: "path" | "file" | "html" | "mermaid" }> =>
  shape.kind !== "path" && shape.kind !== "file" && shape.kind !== "html" && shape.kind !== "mermaid"

function DiagramSourceEditor({
  surface,
  draft,
  ...editor
}: Omit<ComponentProps<typeof MermaidEditor>, "error"> & { readonly surface: DiagramSurface; readonly draft: string }) {
  const { entry } = useDiagram({ ...surface, settled: true, onScreen: true }, draft)
  const error = entry.state === "broken" ? diagramErrorLine(entry.error) : undefined
  return <MermaidEditor {...editor} {...(error === undefined ? {} : { error })} />
}

const shortName = (name: string): string => name.split(/[\s—·]+/)[0] ?? name

const cornerCursor = (corner: Corner): string => (corner === "ne" || corner === "sw" ? "cursor-nesw-resize" : "cursor-nwse-resize")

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

type HandlesPressed = Pick<Press, "handle" | "group" | "waypoint" | "endpoint" | "edge">

const BIND_HALO_PX = 2
const BIND_GAP_PX = 3
const BindTarget = ({ shape, extent, route, label, scale }: { readonly shape: BoardShape; readonly extent: Box | undefined; readonly route?: readonly BoardPoint[]; readonly label?: Box; readonly scale: number }) => {
  const maskId = `bind-halo-${useId().replaceAll(":", "")}`
  const width = BIND_HALO_PX / scale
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
    const a = shape.w / 2
    const b = shape.h / 2
    const grow = a > 0 && b > 0 ? 1 + out * Math.hypot(1 / a, 1 / b) : 1
    const cx = shape.x + a
    const cy = shape.y + b
    return <polygon {...common} points={`${cx},${cy - b * grow} ${cx + a * grow},${cy} ${cx},${cy + b * grow} ${cx - a * grow},${cy}`} />
  }
  const box = isResizable(shape) || shape.kind === "file" ? { x: shape.x, y: shape.y, w: shape.w, h: shape.h } : extent
  if (box === undefined) return null
  return <rect {...common} x={box.x - out} y={box.y - out} width={box.w + out * 2} height={box.h + out * 2} rx={bindRadiusOf(shape) + out} />
}

const bindRadiusOf = (shape: BoardShape): number => {
  if (shape.kind === "file") return 8
  if (shape.kind === "rect" && shape.corners !== "square") return 6
  return 0
}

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
  onNeedsRoom,
  fitting,
  prefersReducedMotion,
  companion,
  toolStripBottom,
  onCarryOut,
  initialBoardId,
  notes,
  viewer,
  chips = true,
  onOwnFace,
  onShapePainted,
  onRetainedShapeCaches,
  probe,
  probeFrames,
  liveFrames = animationFrame,
  routeArrow = routeArrowAmong,
  diagrams = mermaidRenderer,
  diagramTimers = REAL_TIMERS,
  pageFrames = browserPageFrames,
}: {
  readonly client: TendClientPort
  readonly pageFrames?: PageFrames
  readonly liveFrames?: FrameRequest
  readonly routeArrow?: ArrowRouter
  readonly onShapePainted?: (id: string) => void
  readonly onRetainedShapeCaches?: (sizes: { readonly glances: number; readonly htmlHooks: number }) => void
  readonly probe?: ProbeMode
  readonly probeFrames?: ProbeFrames
  readonly diagrams?: DiagramRenderer
  readonly diagramTimers?: DiagramTimers
  readonly onDelegate?: (shape: BoardShape, boardId: string) => void
  readonly openSessionIds?: ReadonlySet<string>
  readonly agentHand?: string
  readonly active?: boolean
  readonly keys?: boolean
  readonly initialCamera?: Camera
  readonly onOwnFace?: (face: TendBoardViewerFace | undefined) => void
  readonly viewer?: TendBoardViewerIdentity
  readonly chips?: boolean
  readonly initialBoardId?: string
  readonly notes?: readonly BoardNote[]
  readonly onCarryOut?: (
    screen: { readonly x: number; readonly y: number },
    boardId: string,
  ) => void
  readonly session?: TendBoardSession
  readonly address?: BoardAddress
  readonly resolveSession?: (id: string) => TendBoardSession | undefined
  readonly stations?: readonly TendBoardStation[]
  readonly onOpenSession?: (id: string, how: SessionOpening) => void
  readonly onDropped?: (board: string) => void
  readonly place?: { readonly card: CarriedCard; readonly nonce: number }
  readonly focus?: BoardFocus
  readonly onNeedsRoom?: (px: number) => void
  readonly fitting: CameraFit
  readonly prefersReducedMotion: () => boolean
  readonly reachOf?: (source: { readonly machine: string; readonly root: string; readonly path: string }) => CardReach
  readonly onOpenCard?: (card: {
    readonly machine: string
    readonly root: string
    readonly path: string
    readonly range?: { readonly from: number; readonly to: number }
  }) => void
  readonly toolStripBottom?: number
  readonly companion?: BoardCompanion
}) {
  const address: BoardAddress =
    addressed ?? (session === undefined ? { session: "" } : { session: session.id })
  const selector = selectorOf(address)
  const holder =
    "session" in address ? session?.conversation : stations.find((candidate) => candidate.id === address.station)
  const boards: Readonly<Record<string, BoardRecord>> = holder?.boards ?? NO_BOARDS
  const wanted = initialBoardId !== undefined && boardFrom(boards, initialBoardId) === undefined ? initialBoardId : undefined
  const ids = wanted === undefined ? Object.keys(boards) : [wanted, ...Object.keys(boards)]
  const [chosen, setChosen] = useState<string | undefined>(initialBoardId)
  const mint = useMintId()
  const activeId = chosen !== undefined && (boardFrom(boards, chosen) !== undefined || chosen === wanted) ? chosen : ids[0]
  const places = useBoardPlaces()
  const here = address
  const hereName = holderName(address, session, stations)
  const hereKey = holderKey(here)
  const heldElsewhere = useMemo(() => heldIn(stations), [stations])
  const heldBy: BoardsHeld = useMemo(
    () => (holder) => (sameHolder(holder, here) ? { name: hereName, boards } : heldElsewhere(holder)),
    [hereKey, hereName, boards, heldElsewhere],
  )
  const [composer, setComposer] = useState<Composer>()
  const [showResolved, setShowResolved] = useState(false)
  const [commentError, setCommentError] = useState<string>()
  const [sendWord, setSendWord] = useState<string>()
  const [recipientChoice, setRecipientChoice] = useState<string>()
  const [commentList, setCommentList] = useState(false)
  const now = useNow()
  const outbox = useCommentOutbox(client.boardComments)
  const [, setOutboxTick] = useState(0)
  useEffect(() => outbox.subscribe({
    changed: () => setOutboxTick((tick) => tick + 1),
    failed: (error) => setCommentError(error instanceof Error ? error.message : String(error)),
  }), [outbox])
  const [heldBack, setHeldBack] = useState<ReadonlySet<string>>(() => new Set())
  const composerOpener = useRef<string | undefined>(undefined)
  const composerStood = useRef(false)
  const startComment = (shape: BoardShape, at: BoardPoint, element?: HtmlElementTarget) => {
    let quoted = element
    if (shape.anchor !== undefined) {
      const page = byId.get(shape.anchor.page)
      if (page?.kind === "html") {
        const selector = boardElementSelector(shape.anchor.element)
        const found = htmlFrames.current.get(page.id)?.locate(selector)
        const cached = pickedQuotes.current.get(JSON.stringify(shape.anchor))
        quoted = { selector, text: found?.text ?? cached?.text ?? "", ...(found === undefined ? {} : { box: { x: found.x, y: found.y, w: found.w, h: found.h } }) }
      }
    }
    const painted = boxOf(shape)
    composerOpener.current = undefined
    setComposer({
      kind: "new",
      target: { shape: shape.id, ...(quoted === undefined ? {} : { element: quoted }), at, ...(painted === undefined ? {} : { box: painted }) },
      board: activeId ?? "",
    })
  }
  const unsentAnswers = useRef(new Map<string, string>())
  const htmlFrames = useRef(new Map<string, HtmlFrame>())
  const [htmlTick, setHtmlTick] = useState(0)
  const [editingPage, setEditingPage] = useState<string>()
  const pickedQuotes = useRef(new Map<string, HtmlElementTarget>())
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
        ;(pin ?? cameraLayer.current)?.focus({ preventScroll: true })
      }
      composerOpener.current = undefined
    }
    composerStood.current = standing
  }, [composer])
  const stored = activeId === undefined ? undefined : (boardFrom(boards, activeId) ?? (activeId === wanted ? EMPTY_BOARD : undefined))
  usePageCaptures({
    captures: client.boardCaptures,
    holder: address,
    board: "session" in address && address.session === "" ? undefined : activeId,
    revision: stored?.revision,
    rectOf: (page) => {
      const layer = cameraLayer.current?.querySelector<HTMLElement>(`[data-page-frame="${CSS.escape(page)}"]`) ?? null
      const room = surface.current?.getBoundingClientRect()
      if (layer === null || room === undefined || layer.classList.contains("invisible") || document.visibilityState !== "visible") return undefined
      const box = layer.getBoundingClientRect()
      const whole = box.width >= 1 && box.height >= 1 && box.left >= room.left && box.top >= room.top && box.right <= room.right && box.bottom <= room.bottom
      return whole ? { x: box.left, y: box.top, width: box.width, height: box.height } : undefined
    },
    timers: useTimers(),
  })
  const ownFace = useBoardPresence({
    presence: client.presence,
    session: "session" in address ? address.session : "",
    board: "session" in address ? activeId : undefined,
    viewer,
    timers: useTimers(),
    visibility: document,
  })
  useEffect(() => {
    onOwnFace?.(ownFace)
  }, [ownFace, onOwnFace])
  const otherHands =
    activeId === undefined || !("session" in address) ? undefined : session?.conversation?.boardViewers?.[activeId]
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, scale: 1 })
  const [restCamera, setRestCamera] = useState<Camera>(camera)
  const steering = useRef(false)
  const [refusal, setRefusal] = useState<string>()
  const [tool, setTool] = useState<Tool>("select")
  const [color, setColor] = useState<BoardColor>("ink")
  const [gesture, setGesture] = useState<Gesture>(IDLE)
  const [pending, setPending] = useState<readonly PendingPatch[]>([])
  const startsInFlight = useRef(new Map<string, Promise<void>>())
  const pendingAnswers = useRef(new Map<string, Promise<void>>())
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
  const [histories, setHistories] = useState<ReadonlyMap<string, History>>(new Map())
  const history = (activeId === undefined ? undefined : histories.get(activeId)) ?? EMPTY_HISTORY
  const setHistory = (board: string, next: History) =>
    setHistories((held) => new Map(held).set(board, next))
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
  const diagramCache = useRef<DiagramCache | null>(null)
  const diagramsHeld = (diagramCache.current ??= new DiagramCache(diagrams))
  const diagramTheme = useDiagramTheme()
  const lastTap = useRef<Tap | undefined>(undefined)
  const draftTimer = useRef<(() => void) | undefined>(undefined)
  const [editor, setEditorState] = useState<Editor>()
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
  const editorRef = useRef<Editor | undefined>(undefined)
  const textEditor = useRef<HTMLTextAreaElement>(null)
  const setEditor = (next: Editor | undefined) => {
    editorRef.current = next
    setEditorState(next)
  }
  const cameraLayer = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const [canvasViewport, setCanvasViewport] = useState(BOARD_FALLBACK_VIEWPORT)
  const sheet = useRef<HTMLDivElement>(null)
  const islandRef = useRef<HTMLDivElement>(null)
  const [islandSize, setIslandSize] = useState(ISLAND_GUESS)
  const islandNatural = useRef(ISLAND_GUESS.width)
  const islandWrapped = useRef(false)
  const pan = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null)
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ camera: Camera; a: { x: number; y: number }; b: { x: number; y: number }; ids: [number, number] } | null>(null)
  const penSeen = useRef(false)
  const penDownId = useRef<number | null>(null)
  const lastPressType = useRef<string>("mouse")
  const [handleHand, setHandleHand] = useState<HandleHand>(firstHandleHand)
  const [spaceDown, setSpaceDown] = useState(false)
  const pressures = useRef<PressureSum>(NO_PRESSURE)
  const fingerTool = useRef<"hand" | "select" | null>(null)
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
  const probing = useMemo(() => (probe ?? probeFromSearch(window.location.search)) === "pen", [probe])

  const [paint] = useState(() => boardPainter())
  const [, setRouteFrame] = useState(0)
  const [liveRouter] = useState(() =>
    frameRouter({ route: (arrow, shapes) => {
      const pages = new Set([arrow.anchor?.page])
      for (const end of [arrow.from, arrow.to]) {
        if (typeof end === "string") pages.add(shapes.find(shape => shape.id === end)?.anchor?.page)
      }
      return routeArrow(arrow, shapes.filter(shape => shape.kind !== "html" || !pages.has(shape.id)))
    }, frame: liveFrames, onStale: () => flushSync(() => setRouteFrame((frame) => frame + 1)) }),
  )
  useEffect(() => () => liveRouter.dispose(), [liveRouter])
  const [pageHeights, setPageHeights] = useState<ReadonlyMap<string, number>>(() => new Map())
  const painting = paint(stored, pending, activeId)
  const fitted = useMemo(() => fittedPages(painting, pageHeights), [painting, pageHeights])
  const editWorld = useRef({ board: fitted, boardId: activeId, selector })
  editWorld.current = { board: fitted, boardId: activeId, selector }
  const board = useMemo(() => fitted === undefined ? undefined : anchoredBoard(fitted, htmlFrames.current), [fitted, htmlTick])
  const measuring = useRef(false)
  const sentHeights = useRef<{ board: string | undefined; heights: Map<string, SentPageHeight> }>({ board: undefined, heights: new Map() })
  useEffect(() => {
    if (fitted === undefined || painting === undefined || activeId === undefined || measuring.current) return
    if (sentHeights.current.board !== activeId) sentHeights.current = { board: activeId, heights: new Map() }
    const sent = sentHeights.current.heights
    const heights = pageHeightMeasurements(painting, pageHeights, sent).slice(0, 200)
    const measures = [...heights.map(({ measure }) => measure), ...anchorMeasurements(fitted, htmlFrames.current)].slice(0, 200)
    if (measures.length === 0) return
    measuring.current = true
    for (const { measure, html } of heights) sent.set(measure.id, { h: measure.h, html })
    void client.patchBoard({ ...selector, board: activeId, expectedRevision: fitted.revision, ops: measures.map(measure => ({ op: "measure", ...measure })) }).then(
      () => { measuring.current = false; setHtmlTick(tick => tick + 1) },
      () => {
        measuring.current = false
        for (const { measure } of heights) sent.delete(measure.id)
      },
    )
  }, [fitted, activeId, htmlTick])
  const clipPrefix = useId().replaceAll(":", "-")
  const regionClips = useMemo(() => {
    const clips = new Map<string, { id: string; box: Box; page: string }>()
    for (const shape of fitted?.shapes ?? []) {
      if (shape.anchor !== undefined) {
        const key = JSON.stringify(shape.anchor)
        if (!clips.has(key)) {
          const clip = htmlFrames.current.get(shape.anchor.page)?.locate(boardElementSelector(shape.anchor.element))?.region?.clip
          if (clip !== undefined && fitted !== undefined) {
            const page = boardPageOrigin(fitted, shape.anchor.page, new Set())
            const id = clipPrefix + Array.from(key).map(char => char.codePointAt(0)!.toString(16)).join("-")
            clips.set(key, { id, page: shape.anchor.page, box: { x: page.x + clip.x, y: page.y + clip.y, w: clip.w, h: clip.h } })
          }
        }
      }
    }
    return clips
  }, [fitted, htmlTick, clipPrefix])
  const shapes = board?.shapes ?? NO_SHAPES
  const alignmentTargets = useMemo(() => snapTargets(shapes), [shapes])
  const undrafted = useMemo(() => paintedOf(shapes), [shapes])
  const byId = undrafted.byId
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
    if (draftOp === undefined) return board
    const proposed = applyOpsLocally(fitted, [draftOp])
    return proposed === undefined ? undefined : anchoredBoard(proposed, htmlFrames.current)
  }, [board, fitted, byId, editor])
  const painted = useMemo(() => (draftBoard === undefined || draftBoard === board ? undrafted : paintedOf(draftBoard.shapes)), [draftBoard, board, undrafted])
  const paintedShapes = painted.shapes
  const paintedById = painted.byId
  const selection = new Set(board?.selection ?? [])
  const world: PenWorld = { pick: (shapes, at, reach) => hitDrawingShape(shapes, at, world.ends, reach, shape => shape.anchor === undefined ? 1 : anchorUnits({ anchor: shape.anchor, placement: shape.placement }, htmlFrames.current)), shapes, selection, ends: (line) => arrowEnds(line, byId), reach: reachFor("mouse", camera.scale), slop: slopAt(camera.scale), snap: { targets: alignmentTargets, scale: camera.scale } }
  const worldFor = (pointerType: string): PenWorld => ({ ...world, reach: reachFor(pointerOf(pointerType), camera.scale) })
  const worldAt = (pointer: string, at: BoardPoint): PenWorld => {
    const held = worldFor(pointer)
    return { ...held, shapes: held.shapes.filter(shape => {
      const clip = shape.anchor === undefined ? undefined : regionClips.get(JSON.stringify(shape.anchor))?.box
      return clip === undefined || (at.x >= clip.x && at.x <= clip.x + clip.w && at.y >= clip.y && at.y <= clip.y + clip.h)
    }) }
  }
  const selectedBy = board?.selectedBy
  const agentSelection =
    selectedBy !== undefined && selectedBy !== "user" && "session" in selectedBy ? selectedBy.session : undefined

  const cameras = useRef(new Map<string, { camera: Camera; fitted: boolean; touched: boolean }>())
  const drawn = shapes.length > 0
  const viewport = () => {
    const rect = surface.current?.getBoundingClientRect()
    return rect === undefined || rect.width === 0 || rect.height === 0
      ? BOARD_FALLBACK_VIEWPORT
      : { width: rect.width, height: rect.height }
  }
  useLayoutEffect(() => {
    const element = surface.current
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
  const placeCamera = (next: Camera | ((held: Camera) => Camera)) => {
    setCamera((held) => {
      const moved = typeof next === "function" ? next(held) : next
      if (activeId !== undefined) {
        const entry = cameras.current.get(activeId)
        cameras.current.set(activeId, { camera: moved, fitted: entry?.fitted ?? false, touched: true })
      }
      return moved
    })
  }
  const steerCamera = (next: Camera | ((held: Camera) => Camera)) => {
    steering.current = true
    placeCamera(next)
  }
  const settleCamera = (next: Camera | ((held: Camera) => Camera)) => {
    steering.current = false
    placeCamera(next)
  }
  const [landingFocus, setLandingFocus] = useState<{ readonly focus: BoardFocus; readonly over: number | undefined }>()
  const focusNow = landingFocus !== undefined && landingFocus.over === focus?.nonce ? landingFocus.focus : focus
  const { mark: focusMark, stopGlide } = useBoardFocus({
    focus: focusNow,
    boardId: activeId,
    board: stored,
    shapes,
    boxOf: (ids) => extentOf(world, new Set(ids)),
    pages: htmlFrames.current,
    pagesLoaded: htmlTick,
    frame: (box, page) => frameCamera(paddedBox(box), viewport(), page ? "width" : "both"),
    heldCamera: () => (activeId === undefined ? undefined : cameras.current.get(activeId)?.camera) ?? camera,
    settleCamera,
    steerCamera,
    frames: liveFrames,
    prefersReducedMotion,
    timers: diagramTimers,
    needsRoom: onNeedsRoom,
    viewportWidth: canvasViewport.width,
  })
  const moveCamera = (next: Camera | ((held: Camera) => Camera)) => {
    stopGlide()
    settleCamera(next)
  }
  useLayoutEffect(() => {
    if (restCamera === camera) return
    if (!steering.current) {
      setRestCamera(camera)
      return
    }
    return diagramTimers.schedule(() => {
      steering.current = false
      setRestCamera(camera)
    }, CAMERA_SETTLE_MS)
  }, [camera, restCamera])
  const fit = () => moveCamera(CAMERA_OF_FIT[fitting](shapes, viewport()))
  const actual = () => moveCamera(actualCamera(shapes, viewport()))
  useLayoutEffect(() => {
    if (activeId === undefined || stored === undefined) return
    const held = cameras.current.get(activeId)
    if (held !== undefined && (held.fitted || held.touched || !drawn)) {
      steering.current = false
      setCamera(held.camera)
      return
    }
    const fitted = initialCamera ?? (drawn ? CAMERA_OF_FIT[fitting](stored.shapes, viewport()) : { x: 0, y: 0, scale: 1 })
    cameras.current.set(activeId, { camera: fitted, fitted: drawn, touched: held?.touched ?? false })
    steering.current = false
    setCamera(fitted)
  }, [activeId, drawn])

  const landOn = (place: BoardPlace, nonce: number) => {
    if (!sameHolder(place.holder, here)) return
    stopGlide()
    if (place.view !== null) {
      cameras.current.set(place.board, { camera: place.view, fitted: true, touched: true })
      if (place.board === activeId) setCamera(place.view)
    }
    setChosen(place.board)
    if (place.page !== null && place.view === null) {
      setLandingFocus({ focus: { shape: place.page, element: null, nonce: -1 - nonce }, over: focus?.nonce })
    }
  }
  const landing = places?.landing ?? null
  const landed = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (landing === null || landed.current === landing.nonce || !sameHolder(landing.place.holder, here)) return
    landed.current = landing.nonce
    landOn(landing.place, landing.nonce)
    places?.landed(landing.nonce)
  }, [landing?.nonce, hereKey])
  const hereNow = useRef<BoardPlace | null>(null)
  hereNow.current = activeId === undefined ? null : { holder: here, board: activeId, page: null, view: camera }
  const attach = places?.attach
  useEffect(() => attach?.(() => hereNow.current), [attach])
  const pageLinks = useMemo(() => [...htmlFrames.current.values()].flatMap((frame) => frame.links()), [htmlTick])
  const linkTargets = useMemo(() => [...shapes.flatMap((shape) => linkedBoard(shape.link) ?? []), ...pageLinks.flatMap((link) => linkedBoard(link) ?? [])], [shapes, pageLinks])
  const pageSessions = useMemo(() => [...new Set(pageLinks.flatMap((link) => linkedSession(link) ?? []))], [pageLinks])
  const linkHistory = useLinkHistory(client, linkTargets, heldBy)
  const standingOf = (to: BoardTarget): LinkStanding => linkStandingOf(to, heldBy, linkHistory)
  const marksHeld = useRef<ReadonlyMap<string, BoardGoMark>>(new Map())
  const marks = useMemo(() => {
    const standing = marksHeld.current
    const kept = (key: string, mark: BoardGoMark) => {
      const held = standing.get(key)
      return [key, held !== undefined && sameMark(held, mark) ? held : mark] as const
    }
    const next = new Map([
      ...linkTargets.map((to) => kept(targetKey(to), goMarkOf(to, linkStandingOf(to, heldBy, linkHistory)))),
      ...pageSessions.map((sessionId) => kept(sessionKey(sessionId), sessionGoMarkOf(sessionId, resolveSession?.(sessionId)))),
    ])
    if (next.size !== standing.size || [...next].some(([key, mark]) => standing.get(key) !== mark)) marksHeld.current = next
    return marksHeld.current
  }, [linkTargets, pageSessions, heldBy, linkHistory, resolveSession])
  const goes = useCallback((link: BoardLink): BoardGoMark => marks.get(link.to === undefined ? sessionKey(link.session) : targetKey(link.to)) ?? PLAIN_GOES(link), [marks])
  const localLandings = useRef(0)
  const follow = useRef<(to: BoardTarget, how: BoardGoHow) => void>(() => {})
  follow.current = (to, how) => {
    if (tool === "comment") return
    const standing = standingOf(to)
    if (standing.kind === "stale") {
      setRefusal(staleRefusal(standing.word))
      return
    }
    setRefusal(undefined)
    if (places !== null) {
      places.follow(to, how)
      return
    }
    localLandings.current += 1
    if (sameHolder(holderOfTarget(to), here)) landOn(placeOfTarget(to), localLandings.current)
    else setRefusal("This board opens another conversation's board only inside Tend's panes.")
  }
  const followLink = useCallback((shape: BoardShape, how: BoardGoHow) => {
    const to = linkedBoard(shape.link)
    if (to !== null) follow.current(to, how)
  }, [])

  const wheelWorld = useRef({ board, camera, activeId })
  wheelWorld.current = { board, camera, activeId }
  useEffect(() => {
    const element = surface.current
    if (element === null) return
    let queued: { deltaX: number; deltaY: number; zoom: boolean; at: { x: number; y: number } } | null = null
    let frame: number | null = null
    const flush = () => {
      frame = null
      const wheel = queued
      queued = null
      if (wheel !== null) {
        stopGlide()
        steerCamera((standing) => wheelCamera(standing, wheel))
      }
    }
    const queue = (deltaX: number, deltaY: number, zoom: boolean, at: BoardPoint) => {
      if (deltaX === 0 && deltaY === 0) return
      queued = queued === null || queued.zoom !== zoom
        ? { deltaX, deltaY, zoom, at }
        : { deltaX: queued.deltaX + deltaX, deltaY: queued.deltaY + deltaY, zoom, at }
      if (frame === null) frame = typeof requestAnimationFrame === "function" ? requestAnimationFrame(flush) : (flush(), null)
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const at = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      const zoom = event.ctrlKey || event.metaKey
      const moved = { ...wheelPixels(event, rect.height) }
      if (!zoom && event.shiftKey) { if (moved.x === 0) moved.x = moved.y; moved.y = 0 }
      const sentByPage = event.target instanceof Element && event.target.closest("iframe") !== null
      if (!zoom && moved.x !== 0 && !sentByPage) {
        const held = wheelWorld.current
        const local = { x: (at.x - held.camera.x) / held.camera.scale, y: (at.y - held.camera.y) / held.camera.scale }
        const page = [...held.board?.shapes ?? []].reverse().find(shape => shape.kind === "html" && local.x >= shape.x && local.x <= shape.x + shape.w && local.y >= shape.y && local.y <= shape.y + shape.h)
        const html = page === undefined ? undefined : htmlFrames.current.get(page.id)
        if (page?.kind === "html" && html !== undefined) {
          queue(0, moved.y, false, at)
          void html.scrollRegion({ x: local.x - page.x, y: local.y - page.y }, moved.x).then(dx => {
            if (wheelWorld.current.activeId === held.activeId) queue(dx, 0, false, at)
          }, error => setRefusal(error instanceof Error ? error.message : String(error)))
          return
        }
      }
      queue(moved.x, moved.y, zoom, at)
    }
    element.addEventListener("wheel", onWheel, { passive: false })
    return () => {
      element.removeEventListener("wheel", onWheel)
      if (frame !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame)
    }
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
    if (remembered === "record" && onBoard === activeId && seen !== undefined && !legacyDeletion) {
      setHistory(onBoard, record(history, fitted ?? seen, anchoredEdits(ops, fitted ?? seen, htmlFrames.current)))
    }
    const sent = remembered === "record" && onBoard === activeId && fitted !== undefined ? anchoredEdits(ops, fitted, htmlFrames.current) : [...ops]
    if (onBoard === activeId && fitted !== undefined) {
      const proposed = applyOpsLocally(fitted, sent)
      for (const op of [...sent]) {
        let id: string | undefined
        if (op.op === "add" || op.op === "replace") id = op.shape.id
        else if (op.op === "set") id = op.id
        const shape = id === undefined ? undefined : proposed?.shapes.find(shape => shape.id === id)
        if (shape !== undefined) {
          for (const { part, value } of boardAnchorParts(shape)) {
            if (value.anchor !== undefined) {
              const selector = boardElementSelector(value.anchor.element)
              const box = htmlFrames.current.get(value.anchor.page)?.locate(selector)
              const cached = pickedQuotes.current.get(JSON.stringify(value.anchor))
              const quote = box === undefined ? cached : { selector, text: box.text, box: { x: box.x, y: box.y, w: box.w, h: box.h } }
              if (quote !== undefined) sent.push({ op: "mark", id: shape.id, part, quote })
            }
          }
        }
      }
    }
    const standing = boardFrom(boards, onBoard)
    const inFlight = pending.filter((entry) => entry.board === onBoard)
    const revision = Math.max(standing?.revision ?? 0, ...inFlight.map((entry) => entry.revision)) + 1
    const entry: PendingPatch = { board: onBoard, revision, ops: sent }
    setPending((held) => [...held, entry])
    const request = { ...selector, board: onBoard, ops: sent }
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
    const prior = standing === undefined ? pendingAnswers.current.get(onBoard) : undefined
    const answer = prior === undefined ? send() : prior.catch(() => {}).then(send)
    pendingAnswers.current.set(onBoard, answer)
    void answer.then(
      () => { if (pendingAnswers.current.get(onBoard) === answer) pendingAnswers.current.delete(onBoard) },
      () => { if (pendingAnswers.current.get(onBoard) === answer) pendingAnswers.current.delete(onBoard) },
    )
    answer
      .then(() => {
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
  const coloured = (ops: readonly BoardOp[]): BoardOp[] =>
    ops.map((op) => (op.op === "add" && color !== "ink" && op.shape.kind !== "mermaid" ? { ...op, shape: { ...op.shape, color } } : op))
  const select = (ids: string[]) => patch([{ op: "select", ids }])
  const pickTool = (next: Tool) => {
    setTool(next)
    if (DRAWING_TOOLS.has(next) && selection.size > 0) select([])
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
  const switchBoard = (id: string) => {
    if (id !== activeId && activeId !== undefined && selection.size > 0) patch([{ op: "select", ids: [] }], activeId)
    if (id !== activeId && hereNow.current !== null) places?.switched(hereNow.current, { holder: here, board: id, page: null, view: null })
    setChosen(id)
  }
  const addBoard = () => {
    setRefusal(undefined)
    const started = startBoard(client, address, mint, nextBoardName(ids.map((id) => boardFrom(boards, id)?.name)))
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
    const made = duplicateOps(shapes, selection, () => newShapeId(mint))
    patch([...made.ops, { op: "select", ids: made.ids }])
  }
  const groupSelection = () => patch(groupOps(shapes, selection, () => newGroupId(mint)))
  const ungroupSelection = () => patch(ungroupOps(shapes, selection))
  const archiveBoard = (id: string) => {
    if (boardFrom(boards, id) === undefined) return
    patch([{ op: "drop" }], id)
  }

  const toBoard = (event: { clientX: number; clientY: number }): BoardPoint => {
    const rect = surface.current?.getBoundingClientRect()
    const sx = event.clientX - (rect?.left ?? 0)
    const sy = event.clientY - (rect?.top ?? 0)
    return { x: (sx - camera.x) / camera.scale, y: (sy - camera.y) / camera.scale }
  }
  const toScreen = (point: BoardPoint): { left: number; top: number } => ({
    left: point.x * camera.scale + camera.x,
    top: point.y * camera.scale + camera.y,
  })

  const [carried, setCarried] = useState<{ readonly kind: "file" | "range"; readonly at: BoardPoint } | null>(null)
  const cardOfDrag = (event: React.DragEvent): CarriedCard | undefined =>
    event.dataTransfer.types.includes(BOARD_CARD_DRAG_TYPE)
      ? carriedCardOf(event.dataTransfer.getData(BOARD_CARD_DRAG_TYPE))
      : undefined
  const carriedKindOf = (event: React.DragEvent): "file" | "range" | undefined => {
    if (!event.dataTransfer.types.includes(BOARD_CARD_DRAG_TYPE)) return undefined
    return event.dataTransfer.types.includes(cardKindType("range")) ? "range" : "file"
  }
  const onDragOver = (event: React.DragEvent) => {
    const kind = carriedKindOf(event)
    if (kind === undefined || activeId === undefined) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "copy"
    const at = toBoard(event)
    const box = CARD_DROP_BOX[kind]
    if (!placeable(at)) return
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
    patch(coloured([{ op: "add", shape: shapeOfCard(newShapeId(mint), card, placed, box) }]))
  }

  const placedNonce = useRef(-1)
  useEffect(() => {
    if (place === undefined || placedNonce.current === place.nonce || activeId === undefined) return
    const room = surface.current?.getBoundingClientRect()
    if (room === undefined) return
    placedNonce.current = place.nonce
    const box = CARD_DROP_BOX[cardDropKind(place.card)]
    const middle = {
      x: (room.width / 2 - camera.x) / camera.scale - box.w / 2,
      y: (room.height / 2 - camera.y) / camera.scale - box.h / 2,
    }
    if (!placeable(middle)) return
    patch(coloured([{ op: "add", shape: shapeOfCard(newShapeId(mint), place.card, middle, box) }]))
  }, [place?.nonce, activeId])


  const holdGesture = (next: Gesture) => {
    gestureRef.current = next
    setGesture(next)
  }
  const paintGesture = (next: Gesture) => flushSync(() => holdGesture(next))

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
      const command = sheetCommandOf(event, editable)
      if (command === null || board === undefined) return
      switch (command.kind) {
        case "escape":
          event.preventDefault()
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
          setSpaceDown(true)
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
      if (event.key === " ") {
        spaceHeld.current = false
        setSpaceDown(false)
      }
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("keyup", onKeyUp)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("keyup", onKeyUp)
    }
  })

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
    const sessionId = linkedSession(shape.link)
    if (sessionId === null) return sameGlance(shape.id, undefined)
    const linked = resolveSession?.(sessionId)
    if (linked !== undefined) remember(linked)
    const glance = glanceOf(sessionId, linked, names.current.get(sessionId), ownedPlaceOf(sessionId), "text" in shape ? shape.text : undefined)
    const subtitle = linked === undefined ? subtitles.current.get(sessionId) : linked.subtitle
    return sameGlance(shape.id, subtitle === undefined ? glance : { ...glance, subtitle })
  }
  const openSession = useRef(onOpenSession)
  openSession.current = onOpenSession
  const openLinked = useCallback((shape: BoardShape, how: SessionOpening) => {
    const sessionId = linkedSession(shape.link)
    if (sessionId !== null) openSession.current?.(sessionId, how)
  }, [])
  const agentProgram = agentSelection === undefined ? undefined : resolveSession?.(agentSelection)?.conversation
  const agentName =
    agentSelection === undefined
      ? undefined
      : agentProgram !== undefined
        ? (agentProgram.programLabel ?? agentProgram.program)
        : shortName(resolveSession?.(agentSelection)?.displayName ?? names.current.get(agentSelection) ?? agentSelection)

  const handled = selection.size === 1 ? paintedShapes.find((shape) => selection.has(shape.id) && isResizable(shape)) : undefined
  const handleBox = handled === undefined || !isResizable(handled) ? undefined : { x: handled.x, y: handled.y, w: handled.w, h: handled.h }
  const groupBox = selection.size > 1 ? extentOf(world, selection) : undefined
  const cornerBox = handleBox ?? groupBox
  const waypointArrow = waypointArrowOf(shapes, selection)
  const endpointLine = endpointLineOf(shapes, selection)
  const endpointEnds = endpointLine === undefined ? undefined : arrowEnds(endpointLine, byId)
  const endHandles: readonly { readonly end: End; readonly point: BoardPoint }[] =
    endpointEnds === undefined ? [] : [{ end: "from", point: endpointEnds.from }, { end: "to", point: endpointEnds.to }]

  const openEditorOn = (shape: BoardShape) => {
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
      const shape = byId.get(standing.id)
      if (shape === undefined || shape.kind !== "mermaid" || shape.source === standing.value) {
        cancelDiagram()
        return
      }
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
        patchDrawing(coloured([{ op: "add", shape: { id: standing.id, kind: "text", x: standing.at.x, y: standing.at.y, text: standing.value } }]))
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
    input.style.height = "0px"
    input.style.height = `${Math.max(editorPlace.height, input.scrollHeight)}px`
  })

  const capture = (event: React.PointerEvent<HTMLDivElement>) => {
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
    }
  }
  const regionPan = useRef<{ pointer: number; board: string | undefined; drag: RegionDrag; frame: HtmlFrame; at: BoardPoint } | null>(null)
  const startPan = (event: React.PointerEvent<HTMLDivElement>) => {
    regionPan.current = null
    if (event.pointerType === "touch" && (tool === "hand" || spaceHeld.current) && fitted !== undefined) {
      const at = toBoard(event)
      const region = [...regionClips.values()].find(({ box }) => at.x >= box.x && at.x <= box.x + box.w && at.y >= box.y && at.y <= box.y + box.h)
      const frame = region === undefined ? undefined : htmlFrames.current.get(region.page)
      if (region !== undefined && frame !== undefined) {
        const page = boardPageOrigin(fitted, region.page, new Set())
        const down = { x: event.clientX, y: event.clientY }
        regionPan.current = { pointer: event.pointerId, board: activeId, drag: { direction: "pending", start: down, last: down }, frame, at: { x: at.x - page.x, y: at.y - page.y } }
      }
    }
    pan.current = { x: event.clientX, y: event.clientY, cx: camera.x, cy: camera.y, moved: false }
    setPanning(true)
    holdGesture({ kind: "pan", from: toBoard(event) })
    capture(event)
  }
  const toSheet = (event: { clientX: number; clientY: number }): { x: number; y: number } => {
    const rect = surface.current?.getBoundingClientRect()
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) }
  }
  const dropTouchHand = () => {
    touches.current.clear()
    pinch.current = null
    pan.current = null
    fingerTool.current = null
    setPanning(false)
    holdGesture(IDLE)
  }
  const pageEdgeOf = (event: React.PointerEvent<HTMLDivElement>): string | undefined =>
    (event.target as Element | null)?.closest?.("[data-page-edge]")?.getAttribute("data-page-edge") ?? undefined
  const handlesPressed = (event: React.PointerEvent<HTMLDivElement>): HandlesPressed => {
    const edge = pageEdgeOf(event)
    if (edge !== undefined) return { edge }
    const target = event.target as Element | null
    const endTarget = target?.closest?.("[data-endpoint]:not([data-hit])") ?? null
    const end = endTarget?.getAttribute("data-endpoint")
    if (end === "from" || end === "to") return handleNamed(null, undefined, end)
    const waypointTarget = target?.closest?.("[data-waypoint]:not([data-hit])") ?? null
    const waypointIndex = Number(waypointTarget?.getAttribute("data-waypoint") ?? Number.NaN)
    if (Number.isInteger(waypointIndex)) return handleNamed(null, waypointIndex)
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
  const touchDown = (event: React.PointerEvent<HTMLDivElement>): boolean => {
    if (event.pointerType !== "touch") return false
    touches.current.set(event.pointerId, toSheet(event))
    if (touches.current.size < 2) {
      if (event.target instanceof Element && event.target.closest("[data-page-frame]") !== null) {
        startPan(event)
        return true
      }
      if (!penSeen.current || tool === "comment") return false
      const at = toBoard(event)
      const fingerWorld = worldAt(event.pointerType, at)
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
    regionPan.current = null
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
  const touchMove = (event: React.PointerEvent<HTMLDivElement>): boolean => {
    if (event.pointerType !== "touch") return false
    if (penDownId.current !== null) return true
    if (!touches.current.has(event.pointerId)) return false
    touches.current.set(event.pointerId, toSheet(event))
    const standing = pinch.current
    if (standing === null) return false
    const a = touches.current.get(standing.ids[0])
    const b = touches.current.get(standing.ids[1])
    if (a !== undefined && b !== undefined) {
      stopGlide()
      steerCamera(pinchCamera(standing, a, b))
    }
    return true
  }
  const touchUp = (event: React.PointerEvent<HTMLDivElement>): boolean => {
    if (event.pointerType !== "touch") return false
    if (penDownId.current !== null) return true
    if (!touches.current.delete(event.pointerId)) return true
    if (pinch.current === null) return false
    if (touches.current.size === 0) pinch.current = null
    return true
  }
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (editor !== undefined) {
      if (editor.kind === "diagram") commitEditor()
      return
    }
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
    if (event.button === 1 || (event.button === 0 && spaceHeld.current)) {
      event.preventDefault()
      startPan(event)
      return
    }
    if (event.button !== 0) return
    if (tool === "comment") {
      const at = toBoard(event)
      const edge = pageEdgeOf(event)
      const under = (edge === undefined ? undefined : byId.get(edge)) ?? hitIn(worldAt(event.pointerType, at), at)
      if (under === undefined) {
        startPan(event)
        return
      }
      startComment(under, at, under.kind === "html" && pageShowingOf(under) === "live" ? htmlFrames.current.get(under.id)?.pick({ x: at.x - under.x, y: at.y - under.y }) : undefined)
      return
    }
    const target = event.target as Element | null
    const card = target?.closest?.("[data-glance]") ?? null
    if (card !== null && card.getAttribute("data-gone") === null) return
    if ((target?.closest?.("[data-board-go-corner]") ?? null) !== null) return
    const at = toBoard(event)
    const next = penDown(tool, worldAt(event.pointerType, at), {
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
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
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
    const region = regionPan.current
    if (region !== null && region.pointer === event.pointerId) {
      const step = dragRegion(region.drag, { x: event.clientX, y: event.clientY })
      if (step.kind === "waiting") return
      if (step.kind === "board") regionPan.current = null
      else {
        region.drag = step.drag
        pan.current = null
        stopGlide()
        if (step.dy !== 0) steerCamera(held => ({ ...held, y: held.y + step.dy }))
        void region.frame.scrollRegion(region.at, step.dx).then(dx => {
          if (wheelWorld.current.activeId === region.board && dx !== 0) steerCamera(held => ({ ...held, x: held.x - dx }))
        }, error => setRefusal(error instanceof Error ? error.message : String(error)))
        return
      }
    }
    const standing = pan.current
    if (standing !== null) {
      const dx = event.clientX - standing.x
      const dy = event.clientY - standing.y
      if (!standing.moved && Math.hypot(dx, dy) < CLICK_SLOP_PX) return
      standing.moved = true
      stopGlide()
      steerCamera((held) => ({ ...held, x: standing.cx + dx, y: standing.cy + dy }))
      return
    }
    if (gestureRef.current.kind === "idle") return
    paintGesture(penMove(gestureRef.current, worldFor(event.pointerType), toBoard(event), event.shiftKey, event.metaKey || event.ctrlKey))
  }
  const patchDrawing = (ops: readonly BoardOp[]) => {
    const additions = ops.filter(op => op.op === "add")
    if (board === undefined || htmlFrames.current.size === 0 || additions.length === 0) { patch(ops); return }
    void Promise.all(ops.map(async op => op.op === "add" ? { ...op, shape: await anchorDrawing(op.shape, board, htmlFrames.current, (anchor, quote) => pickedQuotes.current.set(JSON.stringify(anchor), quote)) } : op)).then(patch, error => setRefusal(error instanceof Error ? error.message : String(error)))
  }
  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const pen = event.pointerType === "pen" && penDownId.current === event.pointerId
    if (pen) penDownId.current = null
    if (touchUp(event)) return
    if (regionPan.current?.pointer === event.pointerId) { regionPan.current = null; setPanning(false) }
    const panned = pan.current
    pan.current = null
    const standing = gestureRef.current
    holdGesture(IDLE)
    const finger = fingerTool.current
    fingerTool.current = null
    if (panned !== null) {
      setPanning(false)
      if (finger === "hand" && !panned.moved && selection.size > 0) select([])
      return
    }
    const held = finger === "select" ? "select" : tool
    const at = toBoard(event)
    const reached = worldFor(event.pointerType)
    const pressed = stillPressedShape(standing, reached, at)
    if (event.pointerType === "touch" && held === "select") {
      const tap: Tap = { at: toSheet(event), time: diagramTimers.now() }
      const pair = isDoubleTap(lastTap.current, tap)
      lastTap.current = pair ? undefined : tap
      if (pair && pressed?.kind === "html") {
        void htmlFrames.current.get(pressed.id)?.editAt({ x: at.x - pressed.x, y: at.y - pressed.y }).catch(error => setRefusal(error instanceof Error ? error.message : String(error)))
        return
      }
      if (pair && pressed?.kind === "mermaid") {
        openEditorOn(pressed)
        return
      }
    }
    if (pressed?.kind === "html" && held === "select") {
      const link = htmlFrames.current.get(pressed.id)?.linkAt({ x: at.x - pressed.x, y: at.y - pressed.y })
      if (link?.to !== undefined) {
        follow.current(link.to, event.metaKey || event.ctrlKey ? "window" : "here")
        return
      }
      if (link !== undefined) {
        openSession.current?.(link.session, linkOpeningOf(event))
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
    const effect = penUp(held, finalGesture, reached, at, () => newShapeId(mint))
    switch (effect.kind) {
      case "patch": {
        const width = pen ? pathWidthOfSum(pressures.current) : undefined
        const ops =
          width === undefined
            ? effect.ops
            : effect.ops.map((op) =>
                op.op === "add" && op.shape.kind === "path" ? { ...op, shape: { ...op.shape, width } } : op,
              )
        patchDrawing(coloured(effect.select === undefined ? ops : [...ops, { op: "select", ids: effect.select }]))
        if (held !== "select" && held !== "path" && held !== "smart" && held !== "eraser") setTool("select")
        return
      }
      case "select":
        select(effect.ids)
        return
      case "edit":
        setEditor({ kind: "place", id: newShapeId(mint), at: effect.at, value: "" })
        return
      case "none":
        return
    }
  }
  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (tool === "comment" || (lastPressType.current === "pen" && INK_TOOLS.has(tool))) return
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
  const handleSize = screenToBoard(HANDLE_PX[handleHand] / 2, camera.scale)
  const handleReach = screenToBoard(HANDLE_HIT_PX[handleHand] / 2, camera.scale)
  const handlesShown = gesture.kind === "idle" && agentSelection === undefined
  const marquee = gesture.kind === "marquee" ? normalizeBox(gesture.from, gesture.to) : undefined
  const diagramSurface: DiagramSurface = {
    cache: diagramsHeld,
    theme: diagramTheme,
    settled: gesture.kind === "idle" && !panning && pinch.current === null,
    onScreen: true,
  }
  const shown = shownBox(camera, canvasViewport)
  const offScreenSurface: DiagramSurface = { ...diagramSurface, onScreen: false }
  const surfaceFor = (shape: BoardShape): DiagramSurface =>
    shape.kind === "mermaid" && !boxesTouch(shape, shown) ? offScreenSurface : diagramSurface
  const restRoom = overscanOf(restCamera, canvasViewport)
  const pagesShowing = pageShowings(paintedShapes.filter((shape) => shape.kind === "html"), restRoom.camera, restRoom.viewport)
  const pageShowingOf = (shape: BoardShape): PageShowing => pagesShowing.get(shape.id) ?? "live"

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
      width: sheetRect === undefined || sheetRect.width === 0 ? BOARD_FALLBACK_VIEWPORT.width : sheetRect.width,
      height: sheetRect === undefined || sheetRect.height === 0 ? BOARD_FALLBACK_VIEWPORT.height : sheetRect.height,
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
    const offset = sheet.current === null || surface.current === null ? 0 : surface.current.getBoundingClientRect().top - sheet.current.getBoundingClientRect().top
    return diagramPanelPlace({ left: at.left, top: at.top + offset, width: shape.w * camera.scale, height: shape.h * camera.scale }, room)
  })()
  const islandRaw = islandModelOf(
    selectedShapes,
    (id) => glanceOf(id, resolveSession?.(id), names.current.get(id)).gone,
    (to) => standingOf(to).kind === "stale",
  )
  const islandModel = onDelegate === undefined ? { ...islandRaw, verbs: islandRaw.verbs.filter((verb) => verb !== "delegate") } : islandRaw
  const textShapes = selectedShapes.filter((shape): shape is Extract<BoardShape, { kind: "text" }> => shape.kind === "text")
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
  const setText = (fields: Record<string, unknown>) => {
    if (textShapes.length === 0) return
    patch(textShapes.map((shape) => ({ op: "set", id: shape.id, fields }) as BoardOp))
  }
  const lineShapes = selectedShapes.filter(isLine)
  const endsModel = endsModelOf(lineShapes)
  const setEnds = (ops: readonly BoardOp[]) => {
    if (ops.length > 0) patch(ops)
  }
  const linkBox = islandModel.box
  const relink = (link: BoardLink) => {
    if (linkBox === undefined) return
    const linked = linkOp(linkBox.id, link)
    patch(linkBox.link === undefined ? [linked] : [{ op: "unlink", id: linkBox.id }, linked])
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
      case "go":
        if (linkBox !== undefined) followLink(linkBox, "here")
        return
      case "open-window":
        if (linkBox !== undefined) followLink(linkBox, "window")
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

  const presenceBox = agentSelection === undefined || selectedShapes.length === 0 ? undefined : boundsOf(selectedShapes, shapes)
  const presencePlace =
    presenceBox === undefined
      ? undefined
      : { left: toScreen({ x: presenceBox.x + presenceBox.w, y: presenceBox.y }).left + 8, top: toScreen({ x: 0, y: presenceBox.y }).top - 4 }

  const touchUi = companion !== undefined
  const cursorKey = panning ? "panning" : spaceHeld.current || tool === "hand" ? "hand" : tool
  const shapePointer = tool === "select" ? "cursor-move" : "cursor-pointer"
  const boardMenuItems: readonly MenuItem[] =
    boardMenu === undefined
      ? []
      : [
          { label: "Rename", onSelect: () => { setBoardMenu(undefined); setEditor({ kind: "tab", board: boardMenu.id, value: boardFrom(boards, boardMenu.id)?.name ?? "" }) } },
          ...(onCarryOut === undefined || touchUi ? [] : [{ label: "Open in a window", onSelect: () => { setBoardMenu(undefined); onCarryOut(besideThisWindow(window), boardMenu.id) } }]),
          { label: "Archive", danger: true, onSelect: () => { setBoardMenu(undefined); archiveBoard(boardMenu.id) } },
        ]
  const zoomMenuItems: readonly MenuItem[] = [
    { label: "Fit", kbd: "⇧1", onSelect: () => { setZoomMenu(false); fit() } },
    { label: "100%", kbd: "⇧0", onSelect: () => { setZoomMenu(false); actual() } },
    { label: "50%", onSelect: () => { setZoomMenu(false); moveCamera((held) => ({ ...held, scale: 0.5 })) } },
    { label: "200%", onSelect: () => { setZoomMenu(false); moveCamera((held) => ({ ...held, scale: 2 })) } },
  ]

  const standingComments = board?.comments ?? NO_COMMENTS
  const commentHolder = (boardId = activeId ?? "") => JSON.stringify([selector, boardId])
  const activeHolder = commentHolder()
  useEffect(() => { outbox.reconcile(activeHolder, standingComments) }, [outbox, standingComments, activeHolder])
  const shownComments = outbox.shown(activeHolder, standingComments)
  const comments: readonly BoardComment[] = shownComments.comments
  const numbered = comments.map((comment, index) => ({ comment, number: index + 1 }))
  const drafts = numbered.filter((entry) => entry.comment.state === "draft")
  const commenting = tool === "comment"
  const phone = companion === "phone"
  const stripBottom = phone ? toolStripBottom ?? PHONE_STRIP_BOTTOM : 12
  const reserve = commenting && !phone && board !== undefined ? panelReserveOf(sheetRoom().width) : 0
  const docked = reserve > 0
  const bar = (commenting || drafts.length > 0) && board !== undefined && !docked
  const barBottom = stripBottom + (phone ? 60 : touchUi ? 56 : 50)
  const composerRoom = () => {
    const room = sheetRoom()
    return { width: Math.max(0, room.width - reserve), height: room.height }
  }
  const worldBoxOf = (id: string, selector: string | null): Box | undefined => {
    const shape = livePainted.byId.get(id)
    if (shape === undefined) return undefined
    const box = extentOf({ ...world, shapes: [shape], ends: (line) => arrowEnds(line, livePainted.byId) }, new Set([id]))
    if (box === undefined || selector === null) return box
    return elementBoxIn(box, htmlFrames.current.get(id), selector)
  }
  const onSheet = (box: Box): { left: number; right: number; top: number; bottom: number } => {
    const corner = toScreen(box)
    const far = toScreen({ x: box.x + box.w, y: box.y + box.h })
    return { left: corner.left, right: far.left, top: corner.top + svgTop, bottom: far.top + svgTop }
  }
  const sheetBoxOf = (box: Box): Box => {
    const edges = onSheet(box)
    return { x: edges.left, y: edges.top, w: edges.right - edges.left, h: edges.bottom - edges.top }
  }
  const composerAvoid = (target: BoardCommentTarget): { left: number; right: number; top: number; bottom: number } | undefined => {
    const framed = worldBoxOf(target.shape, target.element === undefined ? null : target.element.selector) ?? worldBoxOf(target.shape, null)
    return framed === undefined ? undefined : onSheet(framed)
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
  const svgTop = board === undefined || sheet.current === null || surface.current === null
    ? 0
    : surface.current.getBoundingClientRect().top - sheet.current.getBoundingClientRect().top
  const notedBoxes = board === undefined || notes === undefined ? [] : notes.flatMap((note) => {
    const box = note.board === activeId ? worldBoxOf(note.shape, note.element === null ? null : boardElementSelector(note.element)) : undefined
    return box === undefined ? [] : [{ note, box }]
  })
  const anchoredOf = (noted: typeof notedBoxes): readonly AnchoredNote[] => {
    const standing = livePainted.shapes.flatMap((shape) => {
      const box = standsAlone(shape) ? boxOf(shape) : undefined
      return box === undefined ? [] : [{ id: shape.id, box: sheetBoxOf(box) }]
    })
    return noted.map(({ note, box }) => ({
      key: note.key,
      anchor: sheetBoxOf(box),
      others: standing.filter((other) => other.id !== note.shape).map((other) => other.box),
      content: note.content,
    }))
  }
  const pinEdge = board === undefined ? 0 : sheetRoom().width - reserve
  void htmlTick
  const pinPlace = (target: BoardCommentTarget) => {
    const now = livePainted.byId.get(target.shape)
    const frame = htmlFrames.current.get(target.shape)
    const anchor = pinAnchor(target, now, frame === undefined ? undefined : frame.locate)
    const screen = toScreen(anchor.at)
    const left = screen.left <= pinEdge && screen.left > pinEdge - PIN_PX ? pinEdge - PIN_PX : screen.left
    const box = boxOf(now)
    const small = box !== undefined && (box.w * camera.scale < 2 * PIN_PX || box.h * camera.scale < 2 * PIN_PX)
    return { left, top: screen.top + svgTop, removed: anchor.removed, stale: anchor.stale, small, now }
  }
  const pinOf = (id: string, number: number, target: BoardCommentTarget, state: BoardCommentState, replies: number): PinView => {
    const place = pinPlace(target)
    const outgoing = shownComments.marks.get(id)?.phase
    return { id, number, left: place.left, top: place.top, state, replies, label: targetLabel(target, place.now), removed: place.removed, stale: place.stale, small: place.small, ...(outgoing === undefined ? {} : { outgoing }) }
  }
  const pins: PinView[] = board === undefined ? [] : spreadPins([
    ...numbered
      .filter((entry) => showResolved || entry.comment.state !== "resolved" || (composer?.kind === "open" && composer.id === entry.comment.id))
      .map(({ comment, number }) => pinOf(comment.id, number, comment.target, comment.state, comment.replies?.length ?? 0)),
    ...(composer?.kind === "new"
      ? [{ ...pinOf("new", comments.length + 1, composer.target, "draft", 0), removed: false, provisional: true }]
      : []),
  ], touchUi ? PIN_STEP_TOUCH_PX : PIN_STEP_PX)
  const openComment = composer?.kind === "open" ? numbered.find((entry) => entry.comment.id === composer.id) : undefined
  const openOutgoing = openComment === undefined ? undefined : shownComments.marks.get(openComment.comment.id)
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
  const recipientOptions: readonly { id: string; name: string }[] = (() => {
    if ("session" in address) return [{ id: address.session, name: sessionName(address.session) }]
    const hosted = stations.find((station) => station.id === address.station)?.sessions.filter((held) => held.conversation !== undefined) ?? []
    const linked = shapes.flatMap((shape) => linkedSession(shape.link) ?? [])
    return [...new Set([...hosted.map((held) => held.id), ...linked])].map((id) => ({ id, name: sessionName(id) }))
  })()
  const recipientTo = "session" in address ? address.session : recipientChoice ?? (recipientOptions.length === 1 ? recipientOptions[0]!.id : undefined)
  const commentAddress = (board = activeId ?? "") => ({ ...selector, board })
  const closeOpen = (id: string) => setComposer((held) => (held?.kind === "open" && held.id === id ? undefined : held))
  const addDraft = (target: BoardCommentTarget, body: string, boardId = activeId ?? "") => {
    if (activeId === undefined) return
    const onBoard = boardFrom(boards, boardId)
    outbox.add(commentHolder(boardId), { ...commentAddress(boardId), target, body }, onBoard?.revision ?? 0, new Date(now).toISOString())
    setComposer((held) => (held?.kind === "new" && held.target === target ? undefined : held))
  }
  const rewriteDraft = (id: string, body: string, boardId = activeId ?? "") => {
    outbox.rewrite(commentHolder(boardId), { ...commentAddress(boardId), comment: id, body })
    closeOpen(id)
  }
  const deleteComment = (id: string) => {
    outbox.remove(commentHolder(), { ...commentAddress(), comment: id })
    closeOpen(id)
  }
  const replyComment = (id: string, body: string, landed: () => void) => {
    outbox.reply(commentHolder(), { ...commentAddress(), comment: id, body }, standingComments, new Date(now).toISOString())
    landed()
  }
  const resolveComment = (id: string, resolved: boolean) => {
    outbox.resolve(commentHolder(), { ...commentAddress(), comment: id, resolved })
  }
  const clearResolved = () => outbox.clearResolved(commentAddress())
  const goingDrafts = drafts.filter((entry) => !heldBack.has(entry.comment.id) && !shownComments.marks.has(entry.comment.id)).map((entry) => entry.comment)
  const going = goingDrafts.map((comment) => comment.id)
  const sendDrafts = (ids: readonly string[]) => {
    const to = recipientTo
    if (to === undefined || ids.length === 0) return
    setSendWord(undefined)
    outbox.send(commentHolder(), { ...commentAddress(), to, comments: [...ids] }, new Date(now).toISOString())
      .then((sent) => setSendWord(sentWords(sent.length, sessionName(to))), () => setSendWord(undefined))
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
  const htmlHooksHeld = useRef(new Map<string, HtmlShapeHooks>())
  const hooksOnBoard = useRef(activeId)
  if (hooksOnBoard.current !== activeId) { htmlHooksHeld.current.clear(); hooksOnBoard.current = activeId }
  const pageDiagrams = useMemo<PageDiagrams>(
    () => ({ theme: diagramTheme.appearance, draw: (id, source) => diagrams.render(id.replace(/[^A-Za-z0-9_-]/g, "-"), source, diagramTheme) }),
    [diagrams, diagramTheme],
  )
  const retainedReport = useRef(onRetainedShapeCaches)
  retainedReport.current = onRetainedShapeCaches
  useEffect(() => {
    const present = new Set(shapes.map((shape) => shape.id))
    for (const id of glancesHeld.current.keys()) if (!present.has(id)) glancesHeld.current.delete(id)
    for (const id of htmlHooksHeld.current.keys()) if (!present.has(id)) htmlHooksHeld.current.delete(id)
    for (const id of htmlFrames.current.keys()) if (!present.has(id)) htmlFrames.current.delete(id)
    if ([...pageHeights.keys()].some((id) => !present.has(id))) setPageHeights((standing) => new Map([...standing].filter(([id]) => present.has(id))))
    retainedReport.current?.({ glances: glancesHeld.current.size, htmlHooks: htmlHooksHeld.current.size })
  }, [board])
  const pageRegions = useMemo(() => {
    const pages = new Map<string, Map<string, BoardShape[]>>()
    for (const shape of fitted?.shapes ?? []) {
      if (shape.anchor !== undefined) {
        const regions = pages.get(shape.anchor.page) ?? new Map<string, BoardShape[]>()
        const held = regions.get(shape.anchor.element) ?? []
        held.push(shape)
        regions.set(shape.anchor.element, held)
        pages.set(shape.anchor.page, regions)
      }
    }
    return new Map([...pages].map(([page, regions]) => [page, [...regions].map(([element, shapes]): PageRegion => {
      const labels = shapes.flatMap(shape => {
        if (shape.link !== undefined) return [10.5]
        if (!("text" in shape) || !shape.text?.trim()) return []
        return [shape.kind === "text" ? TEXT_SIZE_PX[shape.size ?? "s"] : 12]
      })
      return { element, bounds: boundsOf(shapes) ?? { x: 0, y: 0, w: 0, h: 0 }, minimumLabel: labels.length === 0 ? null : Math.min(...labels) }
    })] as const))
  }, [fitted])
  const regionView = useMemo(() => ({ phone, screenScale: restCamera.scale, wheelPage: restRoom.viewport.height }), [phone, restCamera.scale, restRoom.viewport.height])
  const pageDrawings = useMemo(() => new Map(shapes.flatMap((page, index) => {
    if (page.kind !== "html") return []
    const hits = shapes.slice(index + 1).flatMap((shape): PageHit[] => {
      if (shape.kind === "html") return []
      const box = boundsIn([shape], shapes, byId)
      const clip = shape.anchor === undefined ? undefined : regionClips.get(JSON.stringify(shape.anchor))?.box
      if (clip !== undefined && box !== undefined && !boxesTouch(box, clip)) return []
      const clipped = clip === undefined ? {} : { clip: { x: clip.x - page.x, y: clip.y - page.y, w: clip.w, h: clip.h } }
      if (box === undefined || box.x > page.x + page.w || box.x + box.w < page.x || box.y > page.y + page.h || box.y + box.h < page.y) return []
      if (shape.kind === "path" || shape.kind === "arrow" || shape.kind === "line") {
        const points = shape.kind === "path" ? shape.points : arrowRoute(shape, byId)
        if (points === undefined) return []
        return [{ kind: "stroke", points: points.map(point => ({ x: point.x - page.x, y: point.y - page.y })), width: 12, ...clipped }]
      }
      const kind = shape.kind === "ellipse" || shape.kind === "diamond" ? shape.kind : "box"
      return [{ kind, filled: shape.kind === "text" || shape.anchor === undefined || ("text" in shape && !!shape.text?.trim()) || shape.link !== undefined, x: box.x - page.x, y: box.y - page.y, w: box.w, h: box.h, ...clipped }]
    })
    return [[page.id, hits] as const]
  })), [shapes, byId, regionClips])
  const pagesLive = (tool === "select" || tool === "comment") && restCamera.scale >= PAGE_INPUT_SCALE && handleHand === "fine" && !touchUi && !spaceDown
  const submitAsk = (shapeId: string, painted: string, form: string, fields: readonly PageSubmitField[]) => {
    const current = editWorld.current
    const page = current.board?.shapes.find(shape => shape.id === shapeId)
    if (page?.kind !== "html" || current.board === undefined || current.boardId === undefined || !("session" in current.selector)) return
    const submission = askSubmissionOf(page, form, fields)
    if (submission === null) return
    if (page.html !== painted) {
      setRefusal(ASKS_WIDGET_CHANGED)
      return
    }
    if ("refusal" in submission) {
      setRefusal(submission.refusal)
      return
    }
    void client.sessions.answerAsk(current.selector.session, { ask: submission.ask, values: [...submission.values], source: { kind: "widget", board: current.boardId, revision: current.board.revision } }).then(
      () => setRefusal(undefined),
      error => setRefusal(error instanceof Error ? error.message : String(error)),
    )
  }
  const openAskPage = (shapeId: string, painted: string, element: string) => {
    const current = editWorld.current
    const page = current.board?.shapes.find(shape => shape.id === shapeId)
    if (page?.kind !== "html" || !("session" in current.selector)) return
    const opening = askOpeningOf(page, element)
    if (opening === null) return
    if (page.html !== painted) {
      setRefusal(ASKS_WIDGET_CHANGED)
      return
    }
    void client.sessions.askOpen(current.selector.session, opening.ask, opening.field).then(
      (opened) => {
        setRefusal(undefined)
        if ("url" in opened) openExternalHref(opened.url)
        else if (!openMachineFileLink(opened.file, setRefusal)) setRefusal(MACHINE_FILE_UNOPENABLE)
      },
      error => setRefusal(error instanceof Error ? error.message : String(error)),
    )
  }
  const asksLive = (tool === "select" || tool === "comment") && restCamera.scale >= PAGE_INPUT_SCALE && !spaceDown
  const htmlHooksOf = (shape: BoardShape): HtmlShapeHooks => {
    const picked = composer?.kind === "new" && composer.target.shape === shape.id ? composer.target.element?.selector : undefined
    const held = htmlHooksHeld.current.get(shape.id)
    const regions = pageRegions.get(shape.id) ?? NO_PAGE_REGIONS
    const drawings = pageDrawings.get(shape.id) ?? NO_PAGE_HITS
    const live = ((shape.id === ASKS_WIDGET_SHAPE ? asksLive : pagesLive) || editingPage === shape.id) && pageShowingOf(shape) === "live"
    const passwords = shape.id === ASKS_WIDGET_SHAPE && shape.drawnBy === "tend"
    if (held !== undefined && held.passwords === passwords && held.picking === commenting && held.picked === picked && held.diagrams === pageDiagrams && held.goes === goes && held.live === live && held.frames === pageFrames && held.drawings === drawings && held.regions === regions && held.regionView === regionView) return held
    const id = shape.id
    const hooks: HtmlShapeHooks = {
      onEditing: held?.onEditing ?? (active => setEditingPage(page => {
        if (active) return id
        return page === id ? undefined : page
      })),
      onEdit: held?.onEdit ?? (async (edit: PageLabelEdit, source: string) => {
        const current = editWorld.current
        const page = current.board?.shapes.find(shape => shape.id === id)
        if (current.boardId !== activeId || page?.kind !== "html" || page.html !== source || current.board === undefined || current.boardId === undefined) {
          setRefusal("The page changed while this label was edited. Its current words were kept.")
          return false
        }
        try {
          await client.patchBoard({ ...current.selector, board: current.boardId, expectedRevision: current.board.revision, ops: [{ op: "edit", id, ...edit }] })
          setRefusal(undefined)
          return true
        } catch (error) {
          setRefusal(error instanceof Error ? error.message : String(error))
          return false
        }
      }),
      regions,
      regionView,
      drawings,
      goes,
      diagrams: pageDiagrams,
      picking: commenting,
      ...(picked === undefined ? {} : { picked }),
      live,
      frames: pageFrames,
      onSubmit: held?.onSubmit ?? ((html, form, fields) => submitAsk(id, html, form, fields)),
      passwords,
      onButton: held?.onButton ?? ((html, element) => openAskPage(id, html, element)),
      onHeight: held?.onHeight ?? ((height) => setPageHeights((standing) => (standing.get(id) === height ? standing : new Map(standing).set(id, height)))),
      onFrame: held?.onFrame ?? ((frame) => {
        if (frame === undefined) htmlFrames.current.delete(id)
        else htmlFrames.current.set(id, frame)
        setHtmlTick((tick) => tick + 1)
      }),
    }
    htmlHooksHeld.current.set(id, hooks)
    return hooks
  }
  const panelRows = numbered.map(({ comment, number }) => {
    const outgoing = shownComments.marks.get(comment.id)
    return { comment, number, label: targetLabel(comment.target, paintedById.get(comment.target.shape)), ...(outgoing === undefined ? {} : { outgoing }) }
  })

  const paintShape = (standing: BoardShape) => {
    const following = live?.touched.has(standing.id) === true
    const shape = following ? (livePainted.byId.get(standing.id) ?? standing) : standing
    const glance = glanceFor(shape)
    const selected = selection.has(shape.id)
    const clip = following || shape.anchor === undefined ? undefined : regionClips.get(JSON.stringify(shape.anchor))
    return (
      <g key={shape.kind === "html" ? `${activeId}:${shape.id}` : shape.id} {...(clip === undefined ? {} : { clipPath: `url(#${clip.id})` })}>
      <Shape
        shape={shape}
        units={shape.anchor === undefined ? 1 : anchorUnits({ anchor: shape.anchor, placement: shape.placement }, htmlFrames.current)}
        {...(shape.kind === "html" ? { html: htmlHooksOf(shape) } : {})}
        painted={following ? livePainted : painted}
        editing={editor !== undefined && editor.kind !== "tab" && editor.id === shape.id}
        selected={selected}
        {...(selected ? { presence: agentSelection !== undefined, scale: camera.scale } : {})}
        {...(!selected && commenting && shape.kind === "html" ? { scale: restCamera.scale } : {})}
        pointer={shapePointer}
        {...(glance === undefined
          ? {}
          : {
              glance,
              open: shape.link?.session !== undefined && openSessionIds.has(shape.link.session),
              onOpenLinked: openLinked,
            })}
        {...(onOpenCard === undefined || shape.kind !== "file" ? {} : { openable: true })}
        {...(shape.kind !== "file" || reachOf === undefined ? {} : { reach: reachOf(shape.source) })}
        erasing={erasing.has(shape.id)}
        {...(onShapePainted === undefined ? {} : { onPainted: onShapePainted })}
        {...(shape.kind === "mermaid" ? { diagram: surfaceFor(shape) } : {})}
        {...(shape.link?.to === undefined || !isBoxKind(shape.kind) ? {} : { goes: goes(shape.link), onGo: followLink })}
      />
      </g>
    )
  }
  const shownShapes = paintedShapes.filter(shape => shape.anchor === undefined || pagesShowing.get(shape.anchor.page) === "live").map(shape => live?.touched.has(shape.id) === true ? livePainted.byId.get(shape.id) ?? shape : shape)
  const inkLayers = drawingLayers(shownShapes)

  return (
    <section
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col"
      aria-label="Board"
      data-tool={cursorKey}
      data-sheet=""
    >
      {
}
      <div
        ref={sheet}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-surface bg-[radial-gradient(circle,var(--color-line-strong)_0.8px,transparent_0.9px)] bg-[length:22px_22px]"
      >
        <div className="relative flex min-h-0 flex-1" style={{ paddingRight: reserve }}>
          <div
            ref={surface}
            className={`relative flex min-h-0 min-w-0 flex-1 touch-none select-none overflow-clip ${CURSOR_OF[cursorKey] ?? "cursor-default"}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={(event) => {
              touches.current.delete(event.pointerId)
              if (touches.current.size === 0) pinch.current = null
              if (penDownId.current === event.pointerId) penDownId.current = null
              fingerTool.current = null
              regionPan.current = null
              pan.current = null
              setPanning(false)
              holdGesture(IDLE)
            }}
            onPointerLeave={hidePenDot}
            onDoubleClick={onDoubleClick}
            onDragOver={onDragOver}
            onDragLeave={() => setCarried(null)}
            onDrop={onDrop}
          >
          <div
            ref={cameraLayer}
            className="absolute left-0 top-0 block size-px overflow-visible outline-none"
            role="img"
            tabIndex={-1}
            aria-label={board?.name ?? activeId ?? "empty"}
            data-board={activeId}
            style={{
              transform: cameraTransformOf(camera),
              transformOrigin: "0 0",
              willChange: "transform",
            }}
          >
            <InkLayer>
              <defs>{[...regionClips.values()].map(({ id, box }) => <clipPath key={id} id={id} clipPathUnits="userSpaceOnUse"><rect x={box.x} y={box.y} width={box.w} height={box.h} /></clipPath>)}</defs>
            </InkLayer>
            {inkLayers.map(layer => layer.kind === "page"
              ? <Fragment key={`page:${activeId}:${layer.shape.id}`}>
                  <InkLayer>{paintShape(layer.shape)}</InkLayer>
                  <PageLayer shape={layer.shape} showing={pageShowingOf(layer.shape)} hooks={htmlHooksOf(layer.shape)} />
                </Fragment>
              : <InkLayer key={`ink:${layer.shapes[0]!.id}`}>{layer.shapes.map(paintShape)}</InkLayer>)}
            <InkLayer>
            {carried === null ? null : (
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
            {


}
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

            {preview.map((shape) => (
              <Shape key={shape.id} shape={shape} units={1} painted={undrafted} selected={false} preview {...(shape.kind === "mermaid" ? { diagram: surfaceFor(shape) } : {})} {...(onShapePainted === undefined ? {} : { onPainted: onShapePainted })} />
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
            {
}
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
            {
}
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
            {focusMark === undefined ? null : (
              <PaddedRing box={focusMark.box} scale={camera.scale} stroke={2} mark={{ "data-board-focus": focusMark.isElement ? "element" : "shape" }} />
            )}
            {notedBoxes.map(({ note, box }) => (
              <PaddedRing key={note.key} box={box} scale={camera.scale} stroke={1} mark={{ "data-board-noted": note.key }} />
            ))}
            { }
            {bindTarget === undefined ? null : <BindTarget shape={bindTarget} extent={bindTargetExtent} route={bindTargetRoute} label={bindTargetLabel} scale={camera.scale} />}
            </InkLayer>
          </div>
          </div>
          <span
            ref={penDot}
            aria-hidden="true"
            className="pointer-events-none absolute hidden size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink/40"
          />
        </div>

        {

}
        {board === undefined ? null : (
          <CommentPins pins={pins} reserve={reserve} touch={touchUi} {...(composer?.kind === "open" ? { open: composer.id } : {})} onOpen={openPin} />
        )}
        {notedBoxes.length === 0 ? null : <BoardNotes notes={anchoredOf(notedBoxes)} room={composerRoom()} />}
        {composer === undefined || composerView === undefined ? null : (
          <CommentComposer
            key={composerView.key}
            place={phone ? { kind: "sheet" } : { kind: "beside", anchor: composerView.anchor, room: composerRoom(), ...(composerView.avoid === undefined ? {} : { avoid: composerView.avoid }) }}
            number={composerView.number}
            label={composerView.label}
            detail={composerView.detail}
            {...(openComment === undefined ? {} : { comment: openComment.comment })}
            names={commentNames}
            now={now}
            busy={openOutgoing?.phase === "going"}
            {...(commentError === undefined ? {} : { error: commentError })}
            {...(openOutgoing === undefined ? {} : { outgoing: openOutgoing })}
            replyMarks={openComment === undefined ? [] : shownComments.replyMarks.get(openComment.comment.id) ?? []}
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
            onRetry={outbox.retry}
            onDiscard={(key) => { outbox.discard(key); if (openOutgoing?.key === key && openOutgoing.kind === "add") setComposer(undefined) }}
            onClose={() => setComposer(undefined)}
          />
        )}
        {board !== undefined && ((commenting && docked) || commentList) ? (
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
            {...(sendWord === undefined ? {} : { sent: sendWord })}
            {...(commentError === undefined || composer !== undefined ? {} : { error: commentError })}
            {...(shownComments.sendFailure === undefined ? {} : { sendFailure: shownComments.sendFailure })}
            excluded={heldBack}
            onExclude={holdBack}
            onSend={sendDrafts}
            onOpen={(id) => { setCommentList(false); openPin(id) }}
            onDelete={deleteComment}
            onClearResolved={clearResolved}
            onRetry={outbox.retry}
            onDiscard={outbox.discard}
            onClose={docked ? closeComments : () => setCommentList(false)}
          />
        ) : null}
        {bar && (composer === undefined || !phone) && !commentList ? (
          <CommentBar
            drafts={goingDrafts}
            {...(recipientTo === undefined ? {} : { toName: sessionName(recipientTo) })}
            bottom={barBottom}
            onSend={() => sendDrafts(going)}
            onList={() => setCommentList(true)}
          />
        ) : null}
        { }
        {
}
        <BoardTabs
          {...(places === null || (places.back === null && places.forward === null) ? {} : { lead: <BoardSteps back={places.back} forward={places.forward} touch={touchUi} /> })}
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
        { }
        {viewer !== undefined && chips && !docked ? (
          <BoardViewerChips
            viewers={otherHands}
            self={ownFace ?? viewer}
            className="pointer-events-none absolute right-3 top-[48px] z-[2] flex items-center gap-1.5"
          />
        ) : null}

        {
}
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
                  here={{ holder: here, name: hereName, boards, board: activeId }}
                  current={linkBox.link ?? null}
                  onChoose={relink}
                  onClose={() => setLinkPicker(false)}
                />
              </div>
            ) : null}
          </div>
        )}

        { }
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
              top: editorPlace.top + (sheet.current === null || surface.current === null ? 0 : surface.current.getBoundingClientRect().top - sheet.current.getBoundingClientRect().top),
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

        {

}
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
      </div>
      <RefusalToast refusal={refusal} onGone={() => setRefusal(undefined)} />
      {

}
      {probing ? <PenProbe {...(probeFrames === undefined ? {} : { frames: probeFrames })} /> : null}
      {
}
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
