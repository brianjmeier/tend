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
import { fitDiagram, MERMAID_FIT_INSET, mermaidDigest, mermaidLabel } from "../../../boards/src/board-mermaid"
import type { DiagramTheme } from "../../../kit/src/board-diagram-theme"
import { mountDiagram, mountIdOf, type DiagramCache, type DiagramEntry, type DrawingBox } from "./diagram-cache"
import { fitLine } from "./glance"
import { MERMAID_LOAD_FAILURE } from "./mermaid-render"

export type MermaidShapeRecord = Extract<BoardShape, { kind: "mermaid" }>

/** What the canvas hands every diagram: its cache, the theme for the
 *  appearance on screen, and whether the hand is still. */
export type DiagramSurface = {
  readonly cache: DiagramCache
  readonly theme: DiagramTheme
  readonly settled: boolean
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
 * cache once per digest and appearance; while the hand is mid-gesture the
 * entry last shown stands, and the fresh one is taken up when the hand
 * settles. `retry` forgets a failed load and asks again.
 */
export const useDiagram = (surface: DiagramSurface, source: string): { entry: DiagramEntry; digest: string; retry: () => void; measured: (box: DrawingBox) => void } => {
  const digest = useMemo(() => mermaidDigest(source), [source])
  const { cache, theme, settled } = surface
  const key = `${digest}|${theme.appearance}`
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const [attempt, retry] = useReducer((n: number) => n + 1, 0)
  const settledRef = useRef(settled)
  settledRef.current = settled
  const held = useRef(false)
  const shown = useRef<{ key: string; entry: DiagramEntry } | undefined>(undefined)
  useEffect(() => {
    if (attempt > 0) cache.forget(digest, theme)
    const standing = cache.peek(digest, theme)
    if (standing !== undefined && standing.state !== "drawing" && attempt === 0) return
    let live = true
    void cache.draw(source, theme, digest).then(() => {
      if (!live) return
      if (settledRef.current) bump()
      else held.current = true
    })
    return () => {
      live = false
    }
    // The source's digest and the appearance name the entry; the source
    // itself only rides along to be drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt, cache])
  useEffect(() => {
    if (settled && held.current) {
      held.current = false
      bump()
    }
  }, [settled])
  const current = cache.peek(digest, theme) ?? DRAWING
  if (settled || shown.current === undefined || shown.current.key !== key) shown.current = { key, entry: current }
  return {
    entry: shown.current.entry,
    digest,
    retry: () => retry(),
    measured: (box) => {
      cache.measured(digest, theme, box)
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
  const label = mermaidLabel(shape.source)
  const face =
    entry.state === "broken"
      ? [DIAGRAM_BROKEN_TITLE, diagramErrorLine(entry.error)]
      : entry.state === "unavailable"
        ? [MERMAID_LOAD_FAILURE]
        : entry.state === "drawing"
          ? [label.title === undefined ? label.text : `${label.text} — ${label.title}`]
          : []
  const whole = face.join("\n")
  return (
    <>
      <rect
        className={failed ? "fill-surface stroke-brick" : "fill-surface"}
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
          y={cy - ((face.length - 1) * FACE_LINE) / 2 - (entry.state === "unavailable" ? FACE_LINE : 0)}
          textAnchor="middle"
          dominantBaseline="middle"
          className={`pointer-events-none font-sans stroke-none ${entry.state === "drawing" ? "fill-muted" : "fill-ink"}`}
          style={{ fontSize: FACE_PX, whiteSpace: "pre" }}
        >
          {face.map((line, index) => (
            <tspan key={index} x={cx} y={cy - ((face.length - 1) * FACE_LINE) / 2 + index * FACE_LINE - (entry.state === "unavailable" ? FACE_LINE : 0)}>
              {clip(line)}
            </tspan>
          ))}
        </text>
      )}
      {entry.state !== "unavailable" ? null : (
        /* The one thing here the pointer reaches: the press is its own,
           never the sheet's, so no gesture starts under it. */
        <g
          role="button"
          aria-label={DIAGRAM_RETRY_LABEL}
          data-diagram-retry=""
          className="cursor-pointer"
          pointerEvents="all"
          onPointerDown={(event) => event.stopPropagation()}
          onPointerUp={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            retry()
          }}
        >
          <rect className="fill-ink stroke-none" x={cx - 30} y={cy + 4} width={60} height={24} rx={12} />
          <text x={cx} y={cy + 16} textAnchor="middle" dominantBaseline="middle" className="fill-paper font-sans stroke-none pointer-events-none" style={{ fontSize: FACE_PX }}>
            {DIAGRAM_RETRY_LABEL}
          </text>
        </g>
      )}
    </>
  )
}
