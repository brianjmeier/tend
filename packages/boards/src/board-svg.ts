
import { boardPageOrigin, projectedAnchorShape } from "./board-anchors"
import { boardArrowLabel, boardShapeBounds } from "./board-layout"
import { boardLineDrawing } from "./board-line-ends"
import { mermaidLabel } from "./board-mermaid"
import { BOARD_PALETTE, BOARD_PAPER, BOARD_SELECTION, BOARD_WASH_OPACITY } from "./board-palette"
import {
  BOARD_PATH_WIDTH_DEFAULT,
  isBoundedShape,
  linkedSession,
  renderedArrowRoute,
  type BoardAnchor,
  linkWords,
  type LinkVoice,
  type BoardRecord,
  type BoardShape,
  routeMidpoint,
} from "./board-geometry"
import {
  BOARD_LINK_TITLE,
  boardTextColumns,
  BOARD_LABEL_CHAR_PX,
  BOARD_TEXT_LINE_OF,
  BOARD_TEXT_SIZE_PX,
  boxTextLines,
  textShapeLines,
} from "./board-text"
import { layoutPageText, PAGE_FACE_STAMP, pageDrawnOf, pageOutlineOf, type BoardPage, type PageFace, type PageFaces, type PageReserve } from "./board-page-face"

type Point = { x: number; y: number }
type Box = { x: number; y: number; w: number; h: number }

const MARGIN = 24
const TEXT_SIZE_PX = BOARD_TEXT_SIZE_PX
const TEXT_LINE = BOARD_TEXT_LINE_OF(TEXT_SIZE_PX.s)
const TEXT_CHAR = BOARD_LABEL_CHAR_PX
const FONT = "font-family=\"Helvetica, Arial, sans-serif\" font-size=\"12\""
const FONT_FAMILY = "font-family=\"Helvetica, Arial, sans-serif\""
const inkOf = (shape: BoardShape): string => BOARD_PALETTE.light[shape.color ?? "ink"]
const PAPER = BOARD_PAPER.light
const INK = BOARD_PALETTE.light.ink
const QUIET = BOARD_PALETTE.light.muted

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
    case "html":
    case "file":
    case "mermaid": {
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

const edgeToward = (shape: BoardShape | undefined, center: Point, target: Point): Point => {
  if (
    shape === undefined ||
    !isBoundedShape(shape)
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
    case "html":
    case "file":
    case "mermaid":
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


const fitFromHead = (text: string, columns: number): string =>
  text.length <= columns ? text : `…${text.slice(Math.max(0, text.length - Math.max(1, columns - 1)))}`

const fileCardLines = (shape: Extract<BoardShape, { kind: "file" }>, box: Box): readonly string[] => {
  const columns = Math.max(1, Math.floor((box.w - TEXT_LINE) / TEXT_CHAR))
  const slash = shape.source.path.lastIndexOf("/")
  const file = slash === -1 ? shape.source.path : shape.source.path.slice(slash + 1)
  const directory = slash === -1 ? "" : shape.source.path.slice(0, slash)
  const lines =
    shape.range === undefined
      ? ""
      : shape.range.from === shape.range.to
        ? `  line ${shape.range.from}`
        : `  lines ${shape.range.from}–${shape.range.to}`
  const head = fitFromHead(`${file}${lines}`, columns)
  if (box.h < TEXT_LINE * 2.5) return [head]
  const where = [shape.source.machine, directory === "" ? shape.source.root : `${shape.source.root}/${directory}`].join(" · ")
  return [head, fitFromHead(where, columns)]
}

const fitFromTail = (text: string, columns: number): string => {
  const characters = [...text]
  return characters.length <= columns ? text : `${characters.slice(0, Math.max(1, columns - 1)).join("")}…`
}

const diagramLines = (shape: Extract<BoardShape, { kind: "mermaid" }>, box: Box): readonly { text: string; fill: string; bold?: boolean }[] => {
  const label = mermaidLabel(shape.source)
  const columns = Math.max(1, Math.floor((box.w - TEXT_LINE) / TEXT_CHAR))
  const rows = Math.max(1, Math.floor(box.h / TEXT_LINE))
  return [
    { text: label.text, fill: INK, bold: true },
    ...(label.title === undefined ? [] : [{ text: label.title, fill: INK }]),
    { text: "read its source with board.read", fill: QUIET },
  ]
    .slice(0, rows)
    .map((line) => ({ ...line, text: fitFromTail(line.text, columns) }))
}

const textBlock = (
  x: number,
  y: number,
  lines: readonly string[],
  anchor: "middle" | "start",
  style: { fill?: string; size?: keyof typeof TEXT_SIZE_PX; bold?: boolean; px?: number; lineHeight?: number; halo?: boolean } = {},
): string => {
  const px = style.px ?? TEXT_SIZE_PX[style.size ?? "s"]
  const lineHeight = style.lineHeight ?? BOARD_TEXT_LINE_OF(px)
  const top = y - ((lines.length - 1) * lineHeight) / 2
  const weight = style.bold === true ? ' font-weight="600"' : ""
  const halo = style.halo === true ? ` stroke="${PAPER}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"` : ""
  return lines
    .map(
      (line, index) =>
        `<text x="${round(x)}" y="${round(top + index * lineHeight)}" text-anchor="${anchor}" xml:space="preserve" style="white-space:pre;tab-size:4" dominant-baseline="middle" ${FONT_FAMILY} font-size="${px}"${weight}${halo} fill="${style.fill ?? INK}">${escape(line)}</text>`,
    )
    .join("")
}

export type BoardSvg = { svg: string; width: number; height: number }

const GLYPHS: LinkVoice = {
  session: (session) => `⇢ ${session}`,
  board: (to) => (to.shape === undefined ? `↗ ${to.board}` : `↗ ${to.board} · ${to.shape}`),
}

const anchorPageOf = (shape: BoardShape): string | undefined => shape.anchor?.page

const reservesOf = (board: BoardRecord, shown: readonly BoardShape[]): ReadonlyMap<string, ReadonlyMap<string, PageReserve>> => {
  const reserves = new Map<string, Map<string, PageReserve>>()
  board.shapes.forEach((shape, index) => {
    if (shape.anchor === undefined) return
    const bounds = boardShapeBounds(shown[index]!)
    if (bounds === undefined) return
    const origin = boardPageOrigin(board, shape.anchor.page, new Set())
    const held = reserves.get(shape.anchor.page) ?? new Map<string, PageReserve>()
    const standing = held.get(shape.anchor.element)
    const top = shape.placement?.y ?? bounds.y0 - origin.y
    const bottom = bounds.y1 - origin.y
    held.set(shape.anchor.element, standing === undefined ? { top, bottom } : { top: Math.min(standing.top, top), bottom: Math.max(standing.bottom, bottom) })
    reserves.set(shape.anchor.page, held)
  })
  return reserves
}

const capturedHeight = (box: Box, face: Extract<PageFace, { kind: "captured" }>): number => (box.w * face.height) / face.width

const reachesPast = (shape: BoardShape, page: BoardShape | undefined, face: PageFace | undefined): boolean => {
  if (face?.kind !== "captured" || pageDrawnOf(face) !== "captured" || page === undefined || !isBoundedShape(page)) return true
  const bounds = boardShapeBounds(shape)
  if (bounds === undefined) return false
  const box = boxOf(page)
  return bounds.x0 < box.x || bounds.y0 < box.y || bounds.x1 > box.x + box.w || bounds.y1 > box.y + capturedHeight(box, face)
}

const pageBody = (page: BoardPage, box: Box, face: PageFace, reserves: ReadonlyMap<string, PageReserve>): { svg: string; height: number } => {
  const drawn = pageDrawnOf(face)
  if (face.kind === "captured" && drawn === "captured") {
    const height = capturedHeight(box, face)
    return { svg: `<image x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(height)}" preserveAspectRatio="none" href="data:image/png;base64,${face.png}"/>`, height }
  }
  const blocks = face.kind === "text" && drawn === "text" ? face.blocks : pageOutlineOf(page)
  const layout = layoutPageText(box.w, blocks, reserves)
  const clip = `page-${escape(page.id)}`
  const height = box.h
  const overflows = layout.height > height
  const shown = overflows ? Math.max(0, height - 2 * TEXT_LINE) : height
  const ellipsis = overflows
    ? `<text x="${round(box.x + MARGIN)}" y="${round(box.y + height - TEXT_LINE)}" dominant-baseline="middle" ${FONT} fill="${QUIET}">…</text>`
    : ""
  const rules = layout.rules.map((rule) => `<line x1="${round(box.x + rule.x1)}" y1="${round(box.y + rule.y1)}" x2="${round(box.x + rule.x2)}" y2="${round(box.y + rule.y2)}" stroke="${QUIET}" stroke-width="0.75"/>`)
  const texts = layout.texts.map((text) =>
    `<text x="${round(box.x + text.x)}" y="${round(box.y + text.y)}" xml:space="preserve" style="white-space:pre" dominant-baseline="middle" ${FONT_FAMILY} font-size="${text.px}"${text.bold ? ' font-weight="600"' : ""} fill="${INK}">${escape(text.text)}</text>`)
  return {
    svg: `<clipPath id="${clip}"><rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(shown)}"/></clipPath><g clip-path="url(#${clip})">${rules.join("")}${texts.join("")}</g>${ellipsis}`,
    height,
  }
}

export const boardToSvg = (board: BoardRecord, facesOf: PageFaces): BoardSvg => {
  const faces = new Map(board.shapes.flatMap((shape) => (shape.kind === "html" ? [[shape.id, facesOf(shape)] as const] : [])))
  const projected = board.shapes.map((shape) => projectedAnchorShape(shape, board))
  const reserves = reservesOf(board, projected)
  const pages = new Map(projected.map((shape) => [shape.id, shape]))
  const shown = projected.filter((shape, index) => {
    const page = anchorPageOf(board.shapes[index]!)
    return page === undefined || reachesPast(shape, pages.get(page), faces.get(page))
  })
  const byId = new Map(shown.map((shape) => [shape.id, shape]))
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
  const drawnInk = (shape: BoardShape): string => (selected.has(shape.id) ? BOARD_SELECTION : inkOf(shape))
  const stroke = (shape: BoardShape) =>
    `stroke="${drawnInk(shape)}" stroke-width="${
      shape.kind === "path" && shape.width !== undefined ? shape.width : BOARD_PATH_WIDTH_DEFAULT
    }" fill="none"`
  const washedStroke = (shape: BoardShape) =>
    `stroke="${selected.has(shape.id) ? BOARD_SELECTION : BOARD_PALETTE.light.ink}" stroke-width="${BOARD_PATH_WIDTH_DEFAULT}" fill="${inkOf(shape)}" fill-opacity="${BOARD_WASH_OPACITY}"`
  for (const shape of shown) {
    switch (shape.kind) {
      case "rect":
      case "ellipse":
      case "diamond": {
        const box = boxOf(shape)
        take(box.x, box.y)
        take(box.x + box.w, box.y + box.h)
        const cx = box.x + box.w / 2
        const cy = box.y + box.h / 2
        const radius = shape.kind === "rect" && shape.corners === "square" ? 0 : 2
        const paint = shape.kind === "rect" && shape.fill === "wash" ? washedStroke(shape) : stroke(shape)
        const outline =
          shape.kind === "rect"
            ? `<rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(box.h)}" rx="${radius}" ${paint}/>`
            : shape.kind === "ellipse"
              ? `<ellipse cx="${round(cx)}" cy="${round(cy)}" rx="${round(box.w / 2)}" ry="${round(box.h / 2)}" ${stroke(shape)}/>`
              : `<polygon points="${round(cx)},${round(box.y)} ${round(box.x + box.w)},${round(cy)} ${round(cx)},${round(box.y + box.h)} ${round(box.x)},${round(cy)}" ${stroke(shape)}/>`
        bodies.push(outline)
        if (shape.text !== undefined && shape.text !== "") {
          const lines = boxTextLines(shape)
          const linked = linkedSession(shape.link) !== null
          bodies.push(textBlock(
            linked ? box.x + BOARD_LINK_TITLE.insetX : cx,
            linked ? box.y + BOARD_LINK_TITLE.insetY + lines.length * BOARD_LINK_TITLE.line / 2 : cy,
            lines, linked ? "start" : "middle",
            { fill: inkOf(shape), ...(linked ? { px: BOARD_LINK_TITLE.px, lineHeight: BOARD_LINK_TITLE.line, bold: true } : {}) },
          ))
        }
        if (shape.link !== undefined) {
          bodies.push(
            `<text x="${round(box.x)}" y="${round(box.y + box.h + TEXT_LINE)}" ${FONT} fill="${QUIET}">${escape(linkWords(shape.link, GLYPHS))}</text>`,
          )
          take(box.x, box.y + box.h + TEXT_LINE * 1.5)
        }
        break
      }
      case "text": {
        const lines = textShapeLines(shape)
        const px = TEXT_SIZE_PX[shape.size ?? "s"]
        const lineHeight = BOARD_TEXT_LINE_OF(px)
        const widest = Math.max(0, ...lines.map((line) => boardTextColumns(line))) * ((TEXT_CHAR * px) / TEXT_SIZE_PX.s)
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
      case "html": {
        const box = boxOf(shape)
        const face = faces.get(shape.id)!
        const body = pageBody(shape, box, face, reserves.get(shape.id) ?? new Map())
        take(box.x, box.y - TEXT_LINE * 1.5)
        take(box.x + box.w, box.y + body.height)
        bodies.push(
          `<rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(body.height)}" fill="${PAPER}" stroke="${drawnInk(shape)}" stroke-width="${BOARD_PATH_WIDTH_DEFAULT}"/>`,
          body.svg,
          `<text x="${round(box.x)}" y="${round(box.y - TEXT_LINE / 2)}" ${FONT} fill="${QUIET}">${escape(`${shape.id} · ${PAGE_FACE_STAMP[pageDrawnOf(face)]}`)}</text>`,
        )
        break
      }
      case "file": {
        const box = boxOf(shape)
        take(box.x, box.y)
        take(box.x + box.w, box.y + box.h)
        const lines = fileCardLines(shape, box)
        bodies.push(
          `<rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(box.h)}" rx="2" ${stroke(shape)}/>`,
          ...lines.map((line, index) =>
            textBlock(box.x + TEXT_LINE / 2, box.y + TEXT_LINE * (1 + index), [line], "start", { fill: index === 0 ? inkOf(shape) : QUIET }),
          ),
        )
        break
      }
      case "mermaid": {
        const box = boxOf(shape)
        take(box.x, box.y)
        take(box.x + box.w, box.y + box.h)
        bodies.push(`<rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(box.h)}" rx="2" ${stroke(shape)} stroke-dasharray="6 4"/>`)
        const lines = diagramLines(shape, box)
        const top = box.y + box.h / 2 - ((lines.length - 1) * TEXT_LINE) / 2
        lines.forEach((line, index) => {
          bodies.push(textBlock(box.x + box.w / 2, top + index * TEXT_LINE, [line.text], "middle", { fill: line.fill, ...(line.bold === true ? { bold: true } : {}) }))
        })
        if (shape.link !== undefined) {
          bodies.push(
            `<text x="${round(box.x)}" y="${round(box.y + box.h + TEXT_LINE)}" ${FONT} fill="${QUIET}">${escape(linkWords(shape.link, GLYPHS))}</text>`,
          )
          take(box.x, box.y + box.h + TEXT_LINE * 1.5)
        }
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
        const drawing = boardLineDrawing(shape, route)
        const dash = drawing.dash === undefined ? "" : ` stroke-dasharray="${drawing.dash.map(round).join(" ")}"`
        const points = (line: readonly Point[]) => line.map((point) => `${round(point.x)},${round(point.y)}`).join(" ")
        if (drawing.shaft.length >= 2) {
          bodies.push(
            drawing.shaft.length > 2
              ? `<polyline points="${points(drawing.shaft)}" ${stroke(shape)} stroke-linejoin="round" stroke-linecap="round"${dash}/>`
              : `<line x1="${round(drawing.shaft[0]!.x)}" y1="${round(drawing.shaft[0]!.y)}" x2="${round(drawing.shaft[1]!.x)}" y2="${round(drawing.shaft[1]!.y)}" ${stroke(shape)}${dash}/>`,
          )
        }
        for (const [end, head] of [["arrowhead", drawing.to], ["arrowtail", drawing.from]] as const) {
          if (head === undefined) continue
          for (const point of head.points) take(point.x, point.y)
          const ink = drawnInk(shape)
          bodies.push(
            head.closed
              ? `<polygon data-${end}="${escape(shape.id)}" data-head="${head.kind}" points="${points(head.points)}" stroke="${ink}" stroke-width="${BOARD_PATH_WIDTH_DEFAULT}" fill="${head.fill === "paper" ? PAPER : ink}" stroke-linejoin="round"/>`
              : `<polyline data-${end}="${escape(shape.id)}" data-head="${head.kind}" points="${points(head.points)}" ${stroke(shape)} stroke-linejoin="round" stroke-linecap="round"/>`,
          )
        }
        if (shape.text !== undefined && shape.text !== "") {
          const label = boardArrowLabel(shape, routeMidpoint(route), shown)
          take(label.x - label.width / 2, label.y - label.height / 2)
          take(label.x + label.width / 2, label.y + label.height / 2)
          if (label.leader !== undefined) {
            bodies.push(`<line x1="${round(label.leader.from.x)}" y1="${round(label.leader.from.y)}" x2="${round(label.leader.to.x)}" y2="${round(label.leader.to.y)}" stroke="${QUIET}" stroke-width="0.75" stroke-dasharray="2 3"/>`)
          }
          bodies.push(
            textBlock(label.x, label.y, label.lines, "middle", {
              fill: inkOf(shape),
              halo: true,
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
    `<rect x="${round(x)}" y="${round(y)}" width="${width}" height="${height}" fill="${PAPER}"/>` +
    bodies.join("") +
    `</svg>`
  return { svg, width, height }
}
