/**
 * A board as one SVG string — the optional "image" form of `board.read`.
 *
 * Pure and DOM-free so the daemon can answer it: the same geometry the
 * canvas draws, laid out the same way (boxes, text, arrows clipped to the
 * shapes they anchor on, headless lines, freehand paths), fitted to the
 * drawing with a margin. Ink only — no theme, no paper; the reader is a
 * model, not an eye on a screen. The daemon rasterizes this shared drawing
 * to PNG for image reads; agents receive pixels rather than SVG source.
 */

import { boardArrowLabel } from "./board-layout"
import {
  BOARD_PATH_WIDTH_DEFAULT,
  arrowHeadPoints,
  renderedArrowRoute,
  type BoardAnchor,
  type BoardColor,
  type BoardRecord,
  type BoardShape,
  routeMidpoint,
} from "./board-geometry"
import {
  BOARD_LABEL_CHAR_PX,
  BOARD_TEXT_LINE_OF,
  BOARD_TEXT_SIZE_PX,
  boxTextLines,
  textShapeLines,
} from "./board-text"

type Point = { x: number; y: number }
type Box = { x: number; y: number; w: number; h: number }

const MARGIN = 24
const TEXT_SIZE_PX = BOARD_TEXT_SIZE_PX
const TEXT_LINE = BOARD_TEXT_LINE_OF(TEXT_SIZE_PX.s)
const TEXT_CHAR = BOARD_LABEL_CHAR_PX
const FONT = "font-family=\"Helvetica, Arial, sans-serif\" font-size=\"12\""
const FONT_FAMILY = "font-family=\"Helvetica, Arial, sans-serif\""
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

const boxOf = (shape: { x: number; y: number; w: number; h: number }): Box =>
  shape.w < 0 || shape.h < 0
    ? { x: Math.min(shape.x, shape.x + shape.w), y: Math.min(shape.y, shape.y + shape.h), w: Math.abs(shape.w), h: Math.abs(shape.h) }
    : { x: shape.x, y: shape.y, w: shape.w, h: shape.h }

const centerOf = (shape: BoardShape, byId: ReadonlyMap<string, BoardShape>, depth = 0): Point | undefined => {
  switch (shape.kind) {
    case "rect":
    case "ellipse":
    case "diamond":
    case "evidence":
    case "file": {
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
      const route = renderedArrowRoute(shape, ends.from, ends.to)
      return routeMidpoint(route)
    }
  }
}

/** Where a line leaving `shape` toward `target` crosses the shape's edge. */
const edgeToward = (shape: BoardShape | undefined, center: Point, target: Point): Point => {
  if (
    shape === undefined ||
    !(shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond" || shape.kind === "evidence" || shape.kind === "file")
  ) {
    return center
  }
  const box = boxOf(shape)
  const dx = target.x - center.x
  const dy = target.y - center.y
  if (dx === 0 && dy === 0) return center
  const hw = box.w / 2
  const hh = box.h / 2
  let t: number
  switch (shape.kind) {
    case "rect":
    case "evidence":
    case "file":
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


/** `text` cut from its head to `columns` characters, an ellipsis first —
 *  the tail is what a reader needs from a path: the file and the lines. */
const fitFromHead = (text: string, columns: number): string =>
  text.length <= columns ? text : `…${text.slice(Math.max(0, text.length - Math.max(1, columns - 1)))}`

/**
 * What an evidence card prints, fitted to its box: line one is the file
 * and the range (`focus.ts:118–148`), line two — when the card is tall
 * enough — the machine, root and directory. A card too narrow for even the
 * file keeps the range and the file's tail; a card too short for two lines
 * keeps the first.
 */
const evidenceCardLines = (shape: Extract<BoardShape, { kind: "evidence" }>, box: Box): readonly string[] => {
  const columns = Math.max(1, Math.floor((box.w - TEXT_LINE) / TEXT_CHAR))
  const slash = shape.source.path.lastIndexOf("/")
  const file = slash === -1 ? shape.source.path : shape.source.path.slice(slash + 1)
  const directory = slash === -1 ? "" : shape.source.path.slice(0, slash)
  const head = fitFromHead(`${file}:${shape.range.from}–${shape.range.to}`, columns)
  if (box.h < TEXT_LINE * 2.5) return [head]
  const where = [shape.source.machine, directory === "" ? shape.source.root : `${shape.source.root}/${directory}`].join(" · ")
  return [head, fitFromHead(where, columns)]
}

const textBlock = (
  x: number,
  y: number,
  lines: readonly string[],
  anchor: "middle" | "start",
  style: { fill?: string; size?: keyof typeof TEXT_SIZE_PX; bold?: boolean } = {},
): string => {
  const px = TEXT_SIZE_PX[style.size ?? "s"]
  const lineHeight = BOARD_TEXT_LINE_OF(px)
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
              boxTextLines(shape),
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
        const lines = textShapeLines(shape)
        const px = TEXT_SIZE_PX[shape.size ?? "s"]
        const lineHeight = BOARD_TEXT_LINE_OF(px)
        const widest = Math.max(0, ...lines.map((line) => line.length)) * ((TEXT_CHAR * px) / TEXT_SIZE_PX.s)
        take(shape.x, shape.y - (lines.length * lineHeight) / 2)
        take(shape.x + widest, shape.y + (lines.length * lineHeight) / 2)
        bodies.push(
          textBlock(shape.x, shape.y, lines, "start", {
            fill: inkOf(shape),
            ...(shape.size === undefined ? {} : { size: shape.size }),
            ...(shape.bold === undefined ? {} : { bold: shape.bold }),
          }),
        )
        break
      }
      case "evidence": {
        /* A card wears where it came from on its face — the file and its
           lines first, the machine, root and directory beneath — and
           nothing else: the bytes are the daemon's, by reference, and the
           image has no way to reach them. Every line is fitted to the
           card's width from the head, so the filename and the range are the
           part that always shows, whatever the path's length; nothing
           extends past the card. */
        const box = boxOf(shape)
        take(box.x, box.y)
        take(box.x + box.w, box.y + box.h)
        const lines = evidenceCardLines(shape, box)
        bodies.push(
          `<rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(box.h)}" rx="2" ${stroke(shape)}/>`,
          ...lines.map((line, index) =>
            textBlock(box.x + TEXT_LINE / 2, box.y + TEXT_LINE * (1 + index), [line], "start", { fill: index === 0 ? inkOf(shape) : "#555" }),
          ),
        )
        /* The head's rule: below it stands the excerpt's place, which the
           image leaves blank — the bytes are not its to print. */
        if (lines.length > 1 && box.h >= TEXT_LINE * (lines.length + 1.5)) {
          const rule = round(box.y + TEXT_LINE * (lines.length + 0.5))
          bodies.push(`<line x1="${round(box.x)}" y1="${rule}" x2="${round(box.x + box.w)}" y2="${rule}" stroke="#ccc" stroke-width="1"/>`)
        }
        break
      }
      case "file": {
        /* A file card in an exported drawing is what it is on the canvas: a
           tab carrying the file's own name, and its path beneath when the
           card is tall enough to say more. No range, no rule, no blank
           excerpt below — there is nothing it stands for but the file. */
        const box = boxOf(shape)
        take(box.x, box.y)
        take(box.x + box.w, box.y + box.h)
        const columns = Math.max(1, Math.floor((box.w - TEXT_LINE) / TEXT_CHAR))
        const slash = shape.source.path.lastIndexOf("/")
        const name = slash === -1 ? shape.source.path : shape.source.path.slice(slash + 1)
        const lines =
          box.h < TEXT_LINE * 2.5
            ? [fitFromHead(name, columns)]
            : [fitFromHead(name, columns), fitFromHead(shape.source.path, columns)]
        bodies.push(
          `<rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(box.h)}" rx="2" ${stroke(shape)}/>`,
          ...lines.map((line, index) =>
            textBlock(box.x + TEXT_LINE / 2, box.y + TEXT_LINE * (1 + index), [line], "start", { fill: index === 0 ? inkOf(shape) : "#555" }),
          ),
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
        const route = renderedArrowRoute(shape, ends.from, ends.to)
        for (const point of route) take(point.x, point.y)
        bodies.push(
          route.length > 2
            ? `<polyline points="${route.map((point) => `${round(point.x)},${round(point.y)}`).join(" ")}" ${stroke(shape)} stroke-linejoin="round" stroke-linecap="round"/>`
            : `<line x1="${round(ends.from.x)}" y1="${round(ends.from.y)}" x2="${round(ends.to.x)}" y2="${round(ends.to.y)}" ${stroke(shape)}/>`,
        )
        if (shape.kind === "arrow") {
          const head = arrowHeadPoints(route)
          for (const point of head) take(point.x, point.y)
          if (head.length > 0) bodies.push(`<polyline data-arrowhead="${escape(shape.id)}" points="${head.map((point) => `${round(point.x)},${round(point.y)}`).join(" ")}" ${stroke(shape)} stroke-linejoin="round" stroke-linecap="round"/>`)
        }
        if (shape.text !== undefined && shape.text !== "") {
          const label = boardArrowLabel(shape, routeMidpoint(route), board.shapes)
          take(label.x - label.width / 2, label.y - label.height / 2)
          take(label.x + label.width / 2, label.y + label.height / 2)
          if (label.leader !== undefined) {
            bodies.push(`<line x1="${round(label.leader.from.x)}" y1="${round(label.leader.from.y)}" x2="${round(label.leader.to.x)}" y2="${round(label.leader.to.y)}" stroke="#888" stroke-width="0.75" stroke-dasharray="2 3"/>`)
          }
          bodies.push(
            textBlock(label.x, label.y, label.lines, "middle", {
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
    `<rect x="${round(x)}" y="${round(y)}" width="${width}" height="${height}" fill="#fff"/>` +
    bodies.join("") +
    `</svg>`
  return { svg, width, height }
}
