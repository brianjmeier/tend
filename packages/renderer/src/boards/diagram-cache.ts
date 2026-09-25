/**
 * What a canvas remembers of the diagrams it has drawn (BD-53).
 *
 * A drawing is keyed by the source's digest and the appearance it was
 * drawn for, so a move, a resize, a pan, a duplicate and a preview copy
 * all find the same entry and never draw again; a flip of appearance
 * finds its own entry or draws once. The cache is per canvas, bounded and
 * least-recently-used: sixty-four drawings, then the oldest goes.
 *
 * Every drawing is rendered under a token id — `tend-mmd_src_<digest8>`,
 * one a selector accepts, since Mermaid selects its own drawing by id —
 * and the token is swapped for the shape's own id when the drawing is
 * mounted. A live move or resize keeps that same shape id; a real shape
 * whose id starts with `preview-` keeps its own identity. Distinct real
 * ids cannot share SVG CSS selectors or definitions.
 *
 * The token and the mount ids are disjoint by construction: a mount id is
 * `tend-mmd-` and the shape's id, the token `tend-mmd_src_` and the
 * digest, so they differ at their ninth character whatever the shape is
 * called. That matters because Mermaid finds its drawing with a
 * document-wide `[id="…"]` selector: were a shape named so that its mount
 * id read as another source's token, Mermaid would draw that source
 * straight into the shape's `<g>` on the sheet — past `cleanMermaidSvg`,
 * the one gate every drawing must pass.
 */

import { mermaidDigest } from "../../../boards/src/board-mermaid"
import type { DiagramTheme } from "../../../kit/src/board-diagram-theme"
import type { DiagramError, DiagramRenderer } from "./mermaid-render"

/** How many drawings a canvas keeps. */
export const DIAGRAM_CACHE_SIZE = 64

export type DrawingBox = { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

export type DiagramEntry =
  | { readonly state: "drawing" }
  /** `inner` is the SVG's content without its outer `<svg>`, ids under
   *  the token; `box` is the outer `viewBox` — or, for a drawing that
   *  declares none, what a screen measured once it was mounted. */
  | { readonly state: "drawn"; readonly inner: string; readonly box?: DrawingBox }
  | { readonly state: "broken"; readonly error: DiagramError }
  | { readonly state: "unavailable" }

/* The two prefixes share `tend-mmd` and part there: `_` for a token,
   `-` for a mount. No shape id reaches a token, and no digest a mount. */
const TOKEN_PREFIX = "tend-mmd_src_"
const MOUNT_PREFIX = "tend-mmd-"

/** The id a source is drawn under, before it is mounted. */
export const renderTokenOf = (digest: string): string => `${TOKEN_PREFIX}${digest.slice(0, 8)}`

/** Encode every character reversibly while keeping a CSS id selector safe.
 *  `_` is escaped too, so `a.b` cannot become the same id as `a_b`. */
const mountNameOf = (id: string): string => [...id].map((char) =>
  char === "_" ? "__" : /^[A-Za-z0-9-]$/.test(char) ? char : `_u${char.codePointAt(0)!.toString(16)}_`,
).join("")

/** The id a drawing wears on the sheet. */
export const mountIdOf = (shapeId: string): string => `${MOUNT_PREFIX}${mountNameOf(shapeId)}`

/** The drawing's markup with the token swapped for the mount id. */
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

/**
 * The outer `<svg>` opened up: its content, and its box from the
 * `viewBox` (else its width and height; else none, for a screen to
 * measure). Undefined when the markup holds no svg, or nothing inside it.
 */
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

/** The per-canvas cache: asks the renderer once per key, holds the
 *  answer, and drops the least recently seen entry past its size. */
export class DiagramCache {
  private readonly entries = new Map<string, DiagramEntry>()
  private readonly pending = new Map<string, Promise<DiagramEntry>>()

  constructor(
    readonly renderer: DiagramRenderer,
    readonly capacity = DIAGRAM_CACHE_SIZE,
  ) {}

  /** The entry as it stands, touched as recently used. */
  peek(digest: string, theme: DiagramTheme): DiagramEntry | undefined {
    const key = diagramKeyOf(digest, theme)
    const entry = this.entries.get(key)
    if (entry !== undefined) {
      this.entries.delete(key)
      this.entries.set(key, entry)
    }
    return entry
  }

  /** The entry, drawn if it is not there yet; a second ask while the
   *  first draws shares its answer. */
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
        /* Forgotten while drawing (a retry): the late answer is dropped. */
        if (this.entries.get(key)?.state === "drawing") this.remember(key, entry)
        return entry
      })
    this.pending.set(key, work)
    return work
  }

  /** A drawing that declared no box, measured by the screen that mounted
   *  it: the entry keeps the box for every later mount. */
  measured(digest: string, theme: DiagramTheme, box: DrawingBox): void {
    const key = diagramKeyOf(digest, theme)
    const entry = this.entries.get(key)
    if (entry?.state === "drawn" && entry.box === undefined) this.remember(key, { ...entry, box })
  }

  /** Drops an entry so the next ask draws again — the retry after a
   *  failed load. */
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
