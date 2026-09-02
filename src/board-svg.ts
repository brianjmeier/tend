/**
 * A board as one SVG string — the optional "image" form of `board.read`.
 *
 * Pure and DOM-free so the daemon can answer it: the same geometry the
 * canvas draws, laid out the same way (boxes, text, arrows clipped to the
 * shapes they anchor on, headless lines, freehand paths), fitted to the
 * drawing with a margin. Ink only — no theme, no paper; the reader is a
 * model, not an eye on a screen. PNG rasterizing needs a native dependency
 * Tend does not ship, so the SVG source is the image for now.
 */

import {
  BOARD_PATH_WIDTH_DEFAULT,
  smoothBoardPoints,
  type BoardAnchor,
  type BoardColor,
  type BoardRecord,
  type BoardShape,
} from "./board-geometry"
import { BOARD_BOX_TEXT_INSET_PX, wrapBoardText } from "./board-text"

type Point = { x: number; y: number }
type Box = { x: number; y: number; w: number; h: number }

const MARGIN = 24
const TEXT_LINE = 14
const TEXT_CHAR = 7
const FONT = "font-family=\"Helvetica, Arial, sans-serif\" font-size=\"12\""
const FONT_FAMILY = "font-family=\"Helvetica, Arial, sans-serif\""
const TEXT_SIZE_PX = { s: 12, m: 16, l: 24 } as const
/* The named colours, in ink for a reader that is a model, not an eye: the
   light palette's hues so the drawing's groups still tell apart. */
const COLOR_HEX: Record<BoardColor, string> = {
  ink: "#000",
  accent: "#2653c5",
  green: "#386b34",
  amber: "#75541e",
  brick: "#a2543f",
  muted: "#5d5955",
}
const inkOf = (shape: BoardShape): string => COLOR_HEX[shape.color ?? "ink"]

const escape = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const round = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1))

const boxOf = (shape: Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>): Box =>
  shape.w < 0 || shape.h < 0
    ? { x: Math.min(shape.x, shape.x + shape.w), y: Math.min(shape.y, shape.y + shape.h), w: Math.abs(shape.w), h: Math.abs(shape.h) }
    : { x: shape.x, y: shape.y, w: shape.w, h: shape.h }

const centerOf = (shape: BoardShape, byId: ReadonlyMap<string, BoardShape>, depth = 0): Point | undefined => {
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond": {
      const box = boxOf(shape)
      return { x: box.x + box.w / 2, y: box.y + box.h / 2 }
    }
    case "text":
      return { x: shape.x, y: shape.y }
    case "path": {
      if (shape.points.length === 0) return undefined
      const sum = shape.points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 })
      return { x: sum.x / shape.points.length, y: sum.y / shape.points.length }
    }
    case "arrow":
    case "line": {
      if (depth > 0) return undefined
      const ends = endsOf(shape, byId, depth + 1)
      if (ends === undefined) return undefined
      const route = shape.kind === "arrow" && shape.points !== undefined
        ? smoothBoardPoints([ends.from, ...shape.points, ends.to])
        : [ends.from, ends.to]
      return route[Math.floor(route.length / 2)]
    }
  }
}

/** Where a line leaving `shape` toward `target` crosses the shape's edge. */
const edgeToward = (shape: BoardShape | undefined, center: Point, target: Point): Point => {
  if (shape === undefined || (shape.kind !== "rect" && shape.kind !== "ellipse" && shape.kind !== "diamond")) return center
  const box = boxOf(shape)
  const dx = target.x - center.x
  const dy = target.y - center.y
  if (dx === 0 && dy === 0) return center
  const hw = box.w / 2
  const hh = box.h / 2
  let t: number
  switch (shape.kind) {
    case "rect":
      t = Math.min(hw / Math.abs(dx || Number.EPSILON), hh / Math.abs(dy || Number.EPSILON))
      break
    case "ellipse":
      t = 1 / Math.sqrt((dx * dx) / (hw * hw || Number.EPSILON) + (dy * dy) / (hh * hh || Number.EPSILON))
      break
    case "diamond":
      t = 1 / (Math.abs(dx) / (hw || Number.EPSILON) + Math.abs(dy) / (hh || Number.EPSILON))
      break
  }
  if (!Number.isFinite(t)) return center
  return { x: center.x + dx * t, y: center.y + dy * t }
}

const endsOf = (
  shape: Extract<BoardShape, { kind: "arrow" | "line" }>,
  byId: ReadonlyMap<string, BoardShape>,
  depth = 0,
): { from: Point; to: Point } | undefined => {
  const resolve = (anchor: BoardAnchor): { shape?: BoardShape; center: Point } | undefined => {
    if (typeof anchor !== "string") return { center: anchor }
    if (anchor === shape.id) return undefined
    const target = byId.get(anchor)
    if (target === undefined) return undefined
    const center = centerOf(target, byId, depth)
    return center === undefined ? undefined : { shape: target, center }
  }
  const from = resolve(shape.from)
  const to = resolve(shape.to)
  if (from === undefined || to === undefined) return undefined
  const route = shape.kind === "arrow" ? (shape.points ?? []) : []
  return {
    from: edgeToward(from.shape, from.center, route[0] ?? to.center),
    to: edgeToward(to.shape, to.center, route.at(-1) ?? from.center),
  }
}

const textLines = (text: string): string[] => text.split("\n")

const textBlock = (
  x: number,
  y: number,
  lines: readonly string[],
  anchor: "middle" | "start",
  style: { fill?: string; size?: keyof typeof TEXT_SIZE_PX; bold?: boolean } = {},
): string => {
  const px = TEXT_SIZE_PX[style.size ?? "s"]
  const lineHeight = (TEXT_LINE * px) / TEXT_SIZE_PX.s
  const top = y - ((lines.length - 1) * lineHeight) / 2
  const weight = style.bold === true ? ' font-weight="600"' : ""
  return lines
    .map(
      (line, index) =>
        `<text x="${round(x)}" y="${round(top + index * lineHeight)}" text-anchor="${anchor}" dominant-baseline="middle" ${FONT_FAMILY} font-size="${px}"${weight} fill="${style.fill ?? "#000"}">${escape(line)}</text>`,
    )
    .join("")
}

export type BoardSvg = { svg: string; width: number; height: number }

/** The drawing, fitted with a margin. An empty board is a small blank sheet. */
export const boardToSvg = (board: BoardRecord): BoardSvg => {
  const byId = new Map(board.shapes.map((shape) => [shape.id, shape]))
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
  const bodies: string[] = []
  const selected = new Set(board.selection ?? [])
  const stroke = (shape: BoardShape) =>
    `stroke="${selected.has(shape.id) ? "#3b82f6" : inkOf(shape)}" stroke-width="${
      shape.kind === "path" && shape.width !== undefined ? shape.width : BOARD_PATH_WIDTH_DEFAULT
    }" fill="none"`
  for (const shape of board.shapes) {
    switch (shape.kind) {
      case "rect":
      case "ellipse":
      case "diamond": {
        const box = boxOf(shape)
        take(box.x, box.y)
        take(box.x + box.w, box.y + box.h)
        const cx = box.x + box.w / 2
        const cy = box.y + box.h / 2
        const outline =
          shape.kind === "rect"
            ? `<rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(box.h)}" rx="2" ${stroke(shape)}/>`
            : shape.kind === "ellipse"
              ? `<ellipse cx="${round(cx)}" cy="${round(cy)}" rx="${round(box.w / 2)}" ry="${round(box.h / 2)}" ${stroke(shape)}/>`
              : `<polygon points="${round(cx)},${round(box.y)} ${round(box.x + box.w)},${round(cy)} ${round(cx)},${round(box.y + box.h)} ${round(box.x)},${round(cy)}" ${stroke(shape)}/>`
        bodies.push(outline)
        if (shape.text !== undefined && shape.text !== "") {
          bodies.push(
            textBlock(
              cx,
              cy,
              wrapBoardText(
                shape.text,
                Math.max(0, box.w - BOARD_BOX_TEXT_INSET_PX * 2),
              ),
              "middle",
              { fill: inkOf(shape) },
            ),
          )
        }
        if (shape.link !== undefined) {
          bodies.push(
            `<text x="${round(box.x)}" y="${round(box.y + box.h + TEXT_LINE)}" ${FONT} fill="#555">${escape(`⇢ ${shape.link.session}`)}</text>`,
          )
          take(box.x, box.y + box.h + TEXT_LINE * 1.5)
        }
        break
      }
      case "text": {
        const lines = textLines(shape.text)
        const widest = Math.max(...lines.map((line) => line.length)) * TEXT_CHAR
        take(shape.x, shape.y - (lines.length * TEXT_LINE) / 2)
        take(shape.x + widest, shape.y + (lines.length * TEXT_LINE) / 2)
        bodies.push(
          textBlock(shape.x, shape.y, lines, "start", {
            fill: inkOf(shape),
            ...(shape.size === undefined ? {} : { size: shape.size }),
            ...(shape.bold === undefined ? {} : { bold: shape.bold }),
          }),
        )
        break
      }
      case "path": {
        for (const point of shape.points) take(point.x, point.y)
        if (shape.points.length > 0) {
          bodies.push(
            `<polyline points="${shape.points.map((p) => `${round(p.x)},${round(p.y)}`).join(" ")}" ${stroke(shape)} stroke-linejoin="round" stroke-linecap="round"/>`,
          )
        }
        break
      }
      case "arrow":
      case "line": {
        const ends = endsOf(shape, byId)
        if (ends === undefined) break
        const route = shape.kind === "arrow" && shape.points !== undefined
          ? smoothBoardPoints([ends.from, ...shape.points, ends.to])
          : [ends.from, ends.to]
        for (const point of route) take(point.x, point.y)
        bodies.push(
          route.length > 2
            ? `<polyline points="${route.map((point) => `${round(point.x)},${round(point.y)}`).join(" ")}" ${stroke(shape)} stroke-linejoin="round" stroke-linecap="round" marker-end="url(#head)"/>`
            : `<line x1="${round(ends.from.x)}" y1="${round(ends.from.y)}" x2="${round(ends.to.x)}" y2="${round(ends.to.y)}" ${stroke(shape)}${shape.kind === "arrow" ? ' marker-end="url(#head)"' : ""}/>`,
        )
        if (shape.text !== undefined && shape.text !== "") {
          const mid = route[Math.floor(route.length / 2)]!
          bodies.push(
            textBlock(mid.x, mid.y - TEXT_LINE / 2, textLines(shape.text), "middle", {
              fill: inkOf(shape),
            }),
          )
        }
        break
      }
    }
  }
  const empty = !Number.isFinite(minX)
  const x = empty ? 0 : minX - MARGIN
  const y = empty ? 0 : minY - MARGIN
  const width = empty ? 160 : Math.max(1, Math.ceil(maxX - minX + MARGIN * 2))
  const height = empty ? 90 : Math.max(1, Math.ceil(maxY - minY + MARGIN * 2))
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${round(x)} ${round(y)} ${width} ${height}" width="${width}" height="${height}">` +
    `<defs><marker id="head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker></defs>` +
    `<rect x="${round(x)}" y="${round(y)}" width="${width}" height="${height}" fill="#fff"/>` +
    bodies.join("") +
    `</svg>`
  return { svg, width, height }
}
