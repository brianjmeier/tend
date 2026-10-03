
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef } from "react"

import type { BoardShape } from "../../../boards/src/board-geometry"
import { fitDiagram, MERMAID_FIT_INSET, mermaidDigest, mermaidLabel, mermaidLabelLine } from "../../../boards/src/board-mermaid"
import type { DiagramTheme } from "../../../kit/src/board-diagram-theme"
import { diagramKeyOf, mountDiagram, mountIdOf, type DiagramCache, type DiagramEntry, type DrawingBox } from "./diagram-cache"
import { fitLine } from "./glance"
import { MERMAID_LOAD_FAILURE } from "./mermaid-render"

export type MermaidShapeRecord = Extract<BoardShape, { kind: "mermaid" }>

export type DiagramSurface = {
  readonly cache: DiagramCache
  readonly theme: DiagramTheme
  readonly settled: boolean
  readonly onScreen: boolean
}

export const DIAGRAM_BROKEN_TITLE = "Mermaid could not draw this"
export const DIAGRAM_RETRY_LABEL = "Retry"
const FACE_PX = 12
const FACE_LINE = 16
const FACE_CHAR_RATIO = 0.95

const DRAWING: DiagramEntry = { state: "drawing" }

const DRAWING_PAINT = {
  fill: "#000",
  stroke: "none",
  strokeWidth: 1,
  strokeLinejoin: "miter",
  strokeLinecap: "butt",
  strokeDasharray: "none",
  opacity: 1,
} as const

export const diagramErrorLine = (error: { readonly line?: number; readonly message: string }): string =>
  error.line === undefined ? error.message : `line ${error.line}: ${error.message}`

export const useDiagram = (surface: DiagramSurface, source: string): { entry: DiagramEntry; digest: string; retry: () => void; measured: (box: DrawingBox) => void } => {
  const digest = useMemo(() => mermaidDigest(source), [source])
  const { cache, theme, settled, onScreen } = surface
  const key = diagramKeyOf(digest, theme)
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const [, retried] = useReducer((n: number) => n + 1, 0)
  const settledRef = useRef(settled)
  settledRef.current = settled
  const held = useRef(false)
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
  const room = { x: shape.x + MERMAID_FIT_INSET, y: shape.y + MERMAID_FIT_INSET, w: Math.max(0, shape.w - 2 * MERMAID_FIT_INSET), h: Math.max(0, shape.h - 2 * MERMAID_FIT_INSET) }
  const drawingBox = entry.state === "drawn" ? entry.box : undefined
  const fit = entry.state === "drawn" ? (drawingBox === undefined ? { scale: 1, dx: 0, dy: 0 } : fitDiagram({ x: 0, y: 0, w: room.w, h: room.h }, drawingBox, 0)) : undefined
  const mountRef = useRef<SVGGElement | null>(null)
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
