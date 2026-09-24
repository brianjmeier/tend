/**
 * The BD-58 board: every head at the `to` end, at the `from` end, at both,
 * and both dashed, for each of none, arrow, triangle, diamond and filled
 * diamond, with the relations of a class sketch under them (composition,
 * aggregation, inheritance, two dashed dependencies). One layout for the
 * desk and one for a phone's column. It reaches the harness as the daemon
 * would hand it over: decoded, its text laid out and its arrows routed by
 * the same `packages/boards` functions.
 */
import { decodeBoard, type BoardLineHead, type BoardRecord, type BoardShape } from "../../../packages/boards/src/board-geometry"
import { layoutBoardText } from "../../../packages/boards/src/board-layout"
import { routeBoard } from "../../../packages/boards/src/board-route"

const HEADS: readonly BoardLineHead[] = ["none", "arrow", "triangle", "diamond", "filled-diamond"]
const WORD: Record<BoardLineHead, string> = { none: "none", arrow: "arrow", triangle: "triangle", diamond: "diamond", "filled-diamond": "filled-diamond" }

const text = (id: string, x: number, y: number, t: string, extra: Partial<BoardShape> = {}): BoardShape =>
  ({ id, kind: "text", x, y, text: t, ...extra }) as BoardShape
const line = (id: string, x1: number, y1: number, x2: number, y2: number, fields: Record<string, unknown>): BoardShape =>
  ({ id, kind: "line", from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, ...fields }) as BoardShape
const box = (id: string, x: number, y: number, w: number, h: number, t: string): BoardShape =>
  ({ id, kind: "rect", x, y, w, h, text: t }) as BoardShape
const rel = (id: string, from: string, to: string, fields: Record<string, unknown>): BoardShape =>
  ({ id, kind: "arrow", from, to, route: "auto", ...fields }) as BoardShape

const ends = (head: BoardLineHead, variant: "to" | "from" | "both" | "dash") =>
  variant === "to" ? { toHead: head } : variant === "from" ? { fromHead: head } : variant === "both" ? { fromHead: head, toHead: head } : { fromHead: head, toHead: head, dash: true }

const drawn = (layout: "desktop" | "phone"): BoardRecord => {
  const shapes: BoardShape[] = []
  if (layout === "desktop") {
    const cols = [["to", "to end only"], ["from", "from end only"], ["both", "both ends"], ["dash", "both ends, dashed"]] as const
    shapes.push(text("title", 40, 60, "A head at each end, and a dash", { size: "l", bold: true, wrapWidth: 900 } as Partial<BoardShape>))
    cols.forEach(([, word], c) => shapes.push(text(`col-${c}`, 230 + c * 250, 114, word, { bold: true } as Partial<BoardShape>)))
    HEADS.forEach((head, r) => {
      const y = 170 + r * 64
      shapes.push(text(`row-${head}`, 40, y - 10, WORD[head]))
      cols.forEach(([variant], c) => shapes.push(line(`m-${head}-${variant}`, 230 + c * 250, y, 430 + c * 250, y, ends(head, variant))))
    })
    const y0 = 560
    shapes.push(text("rel-title", 40, y0 - 50, "In use: the relations of a class sketch", { bold: true } as Partial<BoardShape>))
    shapes.push(
      box("board", 200, y0, 150, 50, "Board"),
      box("shape", 560, y0, 150, 50, "Shape"),
      box("renderer", 960, y0, 150, 50, "Renderer"),
      box("session", 200, y0 + 190, 150, 50, "Session"),
      box("arrowk", 460, y0 + 190, 130, 50, "Arrow"),
      box("linek", 680, y0 + 190, 130, 50, "Line"),
      box("image", 960, y0 + 190, 150, 50, "Agent image"),
      rel("r-holds", "board", "shape", { fromHead: "filled-diamond", toHead: "none", text: "holds" }),
      rel("r-has", "session", "board", { fromHead: "diamond", toHead: "none", text: "has" }),
      rel("r-arrow", "arrowk", "shape", { toHead: "triangle" }),
      rel("r-line", "linek", "shape", { toHead: "triangle" }),
      rel("r-draws", "renderer", "shape", { dash: true, text: "draws" }),
      rel("r-image", "image", "shape", { dash: true, color: "accent", text: "draws" }),
    )
  } else {
    shapes.push(text("title", 16, 72, "Heads and a dash", { bold: true } as Partial<BoardShape>))
    HEADS.forEach((head, r) => {
      const y = 106 + r * 100
      shapes.push(text(`row-${head}`, 16, y, WORD[head], { bold: true } as Partial<BoardShape>))
      shapes.push(
        line(`m-${head}-to`, 24, y + 38, 164, y + 38, ends(head, "to")),
        line(`m-${head}-from`, 204, y + 38, 344, y + 38, ends(head, "from")),
        line(`m-${head}-both`, 24, y + 76, 164, y + 76, ends(head, "both")),
        line(`m-${head}-dash`, 204, y + 76, 344, y + 76, ends(head, "dash")),
      )
    })
    shapes.push(text("legend", 16, 612, "left: to · right: from\nbelow: both · both dashed", { size: "s" } as Partial<BoardShape>))
    const y0 = 740
    shapes.push(text("rel-title", 16, y0 - 40, "In use", { bold: true } as Partial<BoardShape>))
    shapes.push(
      box("shape", 10, y0, 110, 44, "Shape"),
      box("renderer", 270, y0, 110, 44, "Renderer"),
      box("arrowk", 10, y0 + 150, 110, 44, "Arrow"),
      box("linek", 140, y0 + 150, 110, 44, "Line"),
      box("board", 270, y0 + 150, 110, 44, "Board"),
      box("session", 270, y0 + 300, 110, 44, "Session"),
      rel("r-holds", "board", "shape", { fromHead: "filled-diamond", toHead: "none" }),
      rel("r-has", "session", "board", { fromHead: "diamond", toHead: "none", text: "has" }),
      rel("r-arrow", "arrowk", "shape", { toHead: "triangle" }),
      rel("r-line", "linek", "shape", { toHead: "triangle" }),
      rel("r-draws", "renderer", "shape", { dash: true, text: "draws" }),
    )
  }
  return { name: "ends", revision: 2, shapes }
}

/** The board as the daemon stores it: decoded, laid out, routed. */
export const endsBoard = (layout: "desktop" | "phone"): BoardRecord =>
  routeBoard(layoutBoardText(decodeBoard(drawn(layout), "board", (detail): never => {
    throw new Error(`the BD-58 fixture board does not decode: ${detail}`)
  })))
