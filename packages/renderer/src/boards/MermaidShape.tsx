/**
 * A Mermaid diagram on the sheet (BD-53): the shape's box, and inside it
 * the drawing Mermaid made of the source, fitted — contained, its aspect
 * kept, centred, never cropped. The drawing comes from the canvas's
 * `DiagramCache`, so a move, a resize, a pan or a pinch changes only the
 * transform, and a result that lands during a gesture waits until the
 * hand is still.
 *
 * The faces (Brian, 2026-09-23): a source Mermaid could not draw keeps
 * its box, wears a brick frame and says so, with the line and the
 * message clipped to the box and whole in its `<title>` — a parse error,
 * no diagram type, a source over the limit, ZenUML. When Mermaid itself
 * could not load, the box says that and offers a Retry pill, the one
 * element here that takes the pointer. Nothing of Mermaid's own error
 * graphic ever reaches the sheet.
 */

import { useEffect, useLayoutEffect, useMemo, useReducer, useRef } from "react"

import type { BoardShape } from "../../../boards/src/board-geometry"
import { fitDiagram, MERMAID_FIT_INSET, mermaidDigest, mermaidLabel, mermaidLabelLine } from "../../../boards/src/board-mermaid"
import type { DiagramTheme } from "../../../kit/src/board-diagram-theme"
import { diagramKeyOf, mountDiagram, mountIdOf, type DiagramCache, type DiagramEntry, type DrawingBox } from "./diagram-cache"
import { fitLine } from "./glance"
import { MERMAID_LOAD_FAILURE } from "./mermaid-render"

export type MermaidShapeRecord = Extract<BoardShape, { kind: "mermaid" }>

/** What the canvas hands every diagram: its cache, the theme for the
 *  appearance on screen, whether the hand is still, and whether the
 *  shape's box is in the camera's view. */
export type DiagramSurface = {
  readonly cache: DiagramCache
  readonly theme: DiagramTheme
  readonly settled: boolean
  /** The shape is on screen. Off screen a face asks for nothing (Brian,
   *  2026-09-23: Mermaid loads only when a diagram shape is on screen)
   *  and shows what it already holds; it asks the moment it comes in. */
  readonly onScreen: boolean
}

export const DIAGRAM_BROKEN_TITLE = "Mermaid could not draw this"
export const DIAGRAM_RETRY_LABEL = "Retry"
/** The face's words, in board px. */
const FACE_PX = 12
const FACE_LINE = 16
/* fitLine counts glance-mono units (6.3px a char); the face's sans at
   12px runs a touch wider. */
const FACE_CHAR_RATIO = 0.95

const DRAWING: DiagramEntry = { state: "drawing" }

/** The initial values of SVG's paint properties. */
const DRAWING_PAINT = {
  fill: "#000",
  stroke: "none",
  strokeWidth: 1,
  strokeLinejoin: "miter",
  strokeLinecap: "butt",
  strokeDasharray: "none",
  opacity: 1,
} as const

/** The face's second line: where and what. */
export const diagramErrorLine = (error: { readonly line?: number; readonly message: string }): string =>
  error.line === undefined ? error.message : `line ${error.line}: ${error.message}`

/**
 * The entry for a source under the surface's theme. It is asked of the
 * cache once per digest and appearance, and the face then holds the
 * answer itself: the cache is bounded and may let a drawing go while its
 * shape is still on the sheet, and a face that kept its own entry neither
 * goes blank nor asks again — it asks only when it holds nothing for its
 * key. While the hand is mid-gesture the entry last shown stands, and the
 * fresh one is taken up when the hand settles. `retry` forgets a failed
 * load and asks again. A face off screen asks nothing — so a board whose
 * diagrams all lie outside the camera never loads Mermaid — and asks as
 * soon as it is on screen, mid-pan included.
 */
export const useDiagram = (surface: DiagramSurface, source: string): { entry: DiagramEntry; digest: string; retry: () => void; measured: (box: DrawingBox) => void } => {
  const digest = useMemo(() => mermaidDigest(source), [source])
  const { cache, theme, settled, onScreen } = surface
  const key = diagramKeyOf(digest, theme)
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const [, retried] = useReducer((n: number) => n + 1, 0)
  const settledRef = useRef(settled)
  settledRef.current = settled
  const held = useRef(false)
  /* The entry this face holds for its key: the cache's when it has one
     (a measured box lands there), else the answer to this face's own ask. */
  const owned = useRef<{ key: string; entry: DiagramEntry } | undefined>(undefined)
  const asked = useRef<{ key: string; answer: Promise<DiagramEntry> } | undefined>(undefined)
  const shown = useRef<{ key: string; entry: DiagramEntry } | undefined>(undefined)
  const standing = cache.peek(digest, theme)
  if (standing !== undefined && standing.state !== "drawing") owned.current = { key, entry: standing }
  else if (owned.current?.key !== key) owned.current = undefined
  useEffect(() => {
    if (owned.current?.key === key || !onScreen) return
    if (asked.current?.key !== key) asked.current = { key, answer: cache.draw(source, theme, digest) }
    let live = true
    void asked.current.answer.then((entry) => {
      if (!live) return
      owned.current = { key, entry }
      if (settledRef.current) bump()
      else held.current = true
    })
    return () => {
      live = false
    }
  })
  useEffect(() => {
    if (settled && held.current) {
      held.current = false
      bump()
    }
  }, [settled])
  const current = owned.current?.entry ?? DRAWING
  if (settled || shown.current === undefined || shown.current.key !== key) shown.current = { key, entry: current }
  return {
    entry: shown.current.entry,
    digest,
    retry: () => {
      cache.forget(digest, theme)
      owned.current = undefined
      asked.current = undefined
      shown.current = undefined
      retried()
    },
    measured: (box) => {
      cache.measured(digest, theme, box)
      const entry = owned.current?.entry
      if (owned.current?.key === key && entry?.state === "drawn" && entry.box === undefined) owned.current = { key, entry: { ...entry, box } }
      bump()
    },
  }
}

/**
 * The diagram inside its box. The `<g>` around it is the canvas's, with
 * the shape's data, stroke and cursor; this draws the box's rect, the
 * fitted drawing and the faces.
 */
export function MermaidFace({
  shape,
  surface,
}: {
  readonly shape: MermaidShapeRecord
  readonly surface: DiagramSurface
}) {
  const { entry, digest, retry, measured } = useDiagram(surface, shape.source)
  const mountId = mountIdOf(shape.id)
  const mounted = useMemo(
    () => (entry.state === "drawn" ? mountDiagram(entry.inner, digest, shape.id) : ""),
    [entry, digest, shape.id],
  )
  /* The drawing's room: the box inside its inset. The drawing is fitted
     into it, and a nested viewport clips what Mermaid draws past its own
     viewBox, as Mermaid's outer svg would have. */
  const room = { x: shape.x + MERMAID_FIT_INSET, y: shape.y + MERMAID_FIT_INSET, w: Math.max(0, shape.w - 2 * MERMAID_FIT_INSET), h: Math.max(0, shape.h - 2 * MERMAID_FIT_INSET) }
  const drawingBox = entry.state === "drawn" ? entry.box : undefined
  const fit = entry.state === "drawn" ? (drawingBox === undefined ? { scale: 1, dx: 0, dy: 0 } : fitDiagram({ x: 0, y: 0, w: room.w, h: room.h }, drawingBox, 0)) : undefined
  const mountRef = useRef<SVGGElement | null>(null)
  /* A drawing with no viewBox (Mermaid's info) is measured once mounted. */
  useLayoutEffect(() => {
    const g = mountRef.current
    if (entry.state !== "drawn" || drawingBox !== undefined || g === null || typeof g.getBBox !== "function") return
    const box = g.getBBox()
    if (box.width > 0 && box.height > 0) measured({ x: box.x, y: box.y, w: box.width, h: box.height })
  }, [entry, drawingBox, measured])
  const failed = entry.state === "broken" || entry.state === "unavailable"
  const cx = shape.x + shape.w / 2
  const cy = shape.y + shape.h / 2
  const clip = (text: string) => fitLine(text, Math.max(1, room.w) * FACE_CHAR_RATIO)
  const labelLine = useMemo(() => mermaidLabelLine(mermaidLabel(shape.source)), [shape.source])
  const face =
    entry.state === "broken"
      ? [DIAGRAM_BROKEN_TITLE, diagramErrorLine(entry.error)]
      : entry.state === "unavailable"
        ? [MERMAID_LOAD_FAILURE]
        : entry.state === "drawing"
          ? [labelLine]
          : []
  const whole = face.join("\n")
  /* The face's first line; an unavailable face rises a line for its Retry pill. */
  const faceTop = cy - ((face.length - 1) * FACE_LINE) / 2 - (entry.state === "unavailable" ? FACE_LINE : 0)
  return (
    <>
      <rect
        className={failed ? "fill-surface stroke-board-brick" : "fill-surface"}
        x={shape.x}
        y={shape.y}
        width={shape.w}
        height={shape.h}
        rx={6}
        data-diagram={entry.state}
      />
      {whole === "" ? null : <title>{whole}</title>}
      {fit === undefined || mounted === "" || room.w <= 0 || room.h <= 0 ? null : (
        <svg
          data-diagram-drawing=""
          x={room.x}
          y={room.y}
          width={room.w}
          height={room.h}
          overflow="hidden"
          pointerEvents="none"
          /* SVG's initial paint, restored: the shape's own `<g>` sets the
             box's stroke, weight, caps and a preview's dashes, and a
             drawing must inherit none of that — Mermaid styled it for a
             document whose defaults these are. */
          style={DRAWING_PAINT}
        >
          <g
            ref={mountRef}
            id={mountId}
            data-diagram-mount=""
            transform={`translate(${fit.dx} ${fit.dy}) scale(${fit.scale})`}
            dangerouslySetInnerHTML={{ __html: mounted }}
          />
        </svg>
      )}
      {face.length === 0 ? null : (
        <text
          data-diagram-face={entry.state}
          x={cx}
          y={faceTop}
          textAnchor="middle"
          dominantBaseline="middle"
          className={`pointer-events-none font-sans stroke-none ${entry.state === "drawing" ? "fill-muted" : "fill-ink"}`}
          style={{ fontSize: FACE_PX, whiteSpace: "pre" }}
        >
          {face.map((line, index) => (
            <tspan key={index} x={cx} y={faceTop + index * FACE_LINE}>
              {clip(line)}
            </tspan>
          ))}
        </text>
      )}
      {entry.state !== "unavailable" ? null : (
        /* The one thing here the pointer reaches: the press is its own,
           never the sheet's, so no gesture starts under it. It is in the
           tab order too, and Enter or Space presses it. */
        <g
          role="button"
          aria-label={DIAGRAM_RETRY_LABEL}
          data-diagram-retry=""
          tabIndex={0}
          className="cursor-pointer outline-none focus-visible:[&>rect]:stroke-accent focus-visible:[&>rect]:stroke-2"
          pointerEvents="all"
          onPointerDown={(event) => event.stopPropagation()}
          onPointerUp={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            retry()
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return
            event.preventDefault()
            event.stopPropagation()
            retry()
          }}
        >
          <rect className="fill-ink stroke-none" x={cx - 30} y={cy + 4} width={60} height={24} rx={12} data-diagram-retry-pill="" />
          <text x={cx} y={cy + 16} textAnchor="middle" dominantBaseline="middle" className="fill-paper font-sans stroke-none pointer-events-none" style={{ fontSize: FACE_PX }}>
            {DIAGRAM_RETRY_LABEL}
          </text>
        </g>
      )}
    </>
  )
}
