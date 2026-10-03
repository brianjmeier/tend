
import { mermaidDigest } from "../../../boards/src/board-mermaid"
import type { DiagramTheme } from "../../../kit/src/board-diagram-theme"
import type { DiagramError, DiagramRenderer } from "./mermaid-render"

export const DIAGRAM_CACHE_SIZE = 64

export type DrawingBox = { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

export type DiagramEntry =
  | { readonly state: "drawing" }
  | { readonly state: "drawn"; readonly inner: string; readonly box?: DrawingBox }
  | { readonly state: "broken"; readonly error: DiagramError }
  | { readonly state: "unavailable" }

const TOKEN_PREFIX = "tend-mmd_src_"
const MOUNT_PREFIX = "tend-mmd-"

export const renderTokenOf = (digest: string): string => `${TOKEN_PREFIX}${digest.slice(0, 8)}`

const mountNameOf = (id: string): string => [...id].map((char) =>
  char === "_" ? "__" : /^[A-Za-z0-9-]$/.test(char) ? char : `_u${char.codePointAt(0)!.toString(16)}_`,
).join("")

export const mountIdOf = (shapeId: string): string => `${MOUNT_PREFIX}${mountNameOf(shapeId)}`

export const mountDiagram = (inner: string, digest: string, shapeId: string): string =>
  inner.replaceAll(renderTokenOf(digest), mountIdOf(shapeId))

export const diagramKeyOf = (digest: string, theme: DiagramTheme): string => `${digest}|${theme.appearance}`

const attribute = (tag: string, name: string): string | undefined => {
  const found = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag)
  return found === null ? undefined : (found[2] ?? found[3])
}

const length = (value: string | undefined): number | undefined => {
  if (value === undefined) return undefined
  const number = Number.parseFloat(value)
  return Number.isFinite(number) && !value.trim().endsWith("%") ? number : undefined
}

export const drawingOf = (svg: string): { inner: string; box?: DrawingBox } | undefined => {
  const open = /<svg\b[^>]*>/i.exec(svg)
  if (open === null) return undefined
  const close = svg.lastIndexOf("</svg>")
  if (close < open.index + open[0].length) return undefined
  const inner = svg.slice(open.index + open[0].length, close)
  if (inner.trim() === "") return undefined
  const viewBox = attribute(open[0], "viewBox")
  let box: DrawingBox | undefined
  if (viewBox !== undefined) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts.every(Number.isFinite)) box = { x: parts[0]!, y: parts[1]!, w: parts[2]!, h: parts[3]! }
  }
  if (box === undefined) {
    const w = length(attribute(open[0], "width"))
    const h = length(attribute(open[0], "height"))
    if (w !== undefined && h !== undefined) box = { x: 0, y: 0, w, h }
  }
  return box === undefined || !(box.w > 0 && box.h > 0) ? { inner } : { inner, box }
}

export class DiagramCache {
  private readonly entries = new Map<string, DiagramEntry>()
  private readonly pending = new Map<string, Promise<DiagramEntry>>()

  constructor(
    readonly renderer: DiagramRenderer,
    readonly capacity = DIAGRAM_CACHE_SIZE,
  ) {}

  peek(digest: string, theme: DiagramTheme): DiagramEntry | undefined {
    const key = diagramKeyOf(digest, theme)
    const entry = this.entries.get(key)
    if (entry !== undefined) {
      this.entries.delete(key)
      this.entries.set(key, entry)
    }
    return entry
  }

  draw(source: string, theme: DiagramTheme, digest = mermaidDigest(source)): Promise<DiagramEntry> {
    const key = diagramKeyOf(digest, theme)
    const held = this.peek(digest, theme)
    if (held !== undefined && held.state !== "drawing") return Promise.resolve(held)
    const inFlight = this.pending.get(key)
    if (inFlight !== undefined) return inFlight
    this.remember(key, { state: "drawing" })
    const work = this.renderer
      .render(renderTokenOf(digest), source, theme)
      .then((result): DiagramEntry => {
        if ("failed" in result) return { state: "unavailable" }
        if ("error" in result) return { state: "broken", error: result.error }
        const drawing = drawingOf(result.svg)
        return drawing === undefined
          ? { state: "broken", error: { message: "Mermaid drew nothing" } }
          : { state: "drawn", inner: drawing.inner, ...(drawing.box === undefined ? {} : { box: drawing.box }) }
      })
      .catch((): DiagramEntry => ({ state: "unavailable" }))
      .then((entry) => {
        this.pending.delete(key)
        if (this.entries.get(key)?.state === "drawing") this.remember(key, entry)
        return entry
      })
    this.pending.set(key, work)
    return work
  }

  measured(digest: string, theme: DiagramTheme, box: DrawingBox): void {
    const key = diagramKeyOf(digest, theme)
    const entry = this.entries.get(key)
    if (entry?.state === "drawn" && entry.box === undefined) this.remember(key, { ...entry, box })
  }

  forget(digest: string, theme: DiagramTheme): void {
    const key = diagramKeyOf(digest, theme)
    this.entries.delete(key)
    this.pending.delete(key)
  }

  get size(): number {
    return this.entries.size
  }

  private remember(key: string, entry: DiagramEntry): void {
    this.entries.delete(key)
    this.entries.set(key, entry)
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
      this.pending.delete(oldest)
    }
  }
}
