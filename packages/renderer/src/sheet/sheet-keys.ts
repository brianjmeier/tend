/**
 * The sheet's keys (h4): Esc clears the selection — never leaves the pane
 * — ⌘A all, Delete, ⌘D duplicate, ⌘G group / ⌘⇧G ungroup, ⌘Z / ⌘⇧Z, space+drag hand, the bare tool
 * keys (the letters V H S R D O A L P T E and Excalidraw's digits 1–9,
 * pen.ts's TOOL_KEYS) and C for the colour well. A bare key fires only
 * while focus is outside an editable field (h3 key scope); the ⌘ chords
 * the sheet owns fire whenever the sheet is on stage; N is the Comment
 * tool. Pure: an event's facts in, a command out — the canvas runs it.
 */

import type { ToolName } from "../../../kit/src/icons"
import { TOOL_KEYS, TOOLS, type Tool } from "../boards/pen"

export type SheetCommand =
  | { readonly kind: "escape" }
  | { readonly kind: "select-all" }
  | { readonly kind: "delete" }
  | { readonly kind: "duplicate" }
  | { readonly kind: "group" }
  | { readonly kind: "ungroup" }
  | { readonly kind: "undo" }
  | { readonly kind: "redo" }
  | { readonly kind: "edit-text" }
  | { readonly kind: "space"; readonly down: boolean }
  | { readonly kind: "nudge"; readonly dx: number; readonly dy: number }
  | { readonly kind: "fit" }
  | { readonly kind: "actual" }
  | { readonly kind: "tool"; readonly tool: Tool }
  | { readonly kind: "colour" }

export type SheetKeyEvent = {
  readonly key: string
  readonly code?: string
  readonly metaKey?: boolean
  readonly ctrlKey?: boolean
  readonly altKey?: boolean
  readonly shiftKey?: boolean
}

/** The strip's letters (gen_board.py tools), by the pen's tool names: each
 *  tool's first key, as the strip prints it. */
export const TOOL_LETTER: Readonly<Record<Tool, string>> = Object.fromEntries(
  TOOLS.map((tool) => [tool, TOOL_KEYS[tool][0]!.toUpperCase()]),
) as Record<Tool, string>

/** The kit's glyph name for a pen tool (the pen says path, the strip pencil). */
export const TOOL_GLYPH: Readonly<Record<Tool, ToolName>> = {
  select: "select",
  hand: "hand",
  smart: "smart",
  rect: "rect",
  diamond: "diamond",
  ellipse: "ellipse",
  arrow: "arrow",
  line: "line",
  path: "pencil",
  text: "text",
  eraser: "eraser",
  comment: "comment",
}

const NUDGE: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** Where focus stands: outside any field (`false`), in a field that holds
 *  text of its own (`true`), or on a choice — a `<select>` — which keeps
 *  the letters and the arrows for its options but has no text to undo, so
 *  the sheet's history chords still reach the sheet (BD-58: a head just
 *  picked in the Ends control is undone with ⌘Z where focus stays). */
export type SheetFocus = boolean | "choice"

export const sheetCommandOf = (event: SheetKeyEvent, editable: SheetFocus): SheetCommand | null => {
  const command = event.metaKey === true || event.ctrlKey === true
  if (event.key === "Escape") return editable !== false ? null : { kind: "escape" }
  if (editable === "choice") {
    if (!command || event.altKey === true) return null
    const history = sheetCommandOf(event, false)
    return history?.kind === "undo" || history?.kind === "redo" ? history : null
  }
  if (editable) return null
  const letter = event.key.length === 1 ? event.key.toLowerCase() : ""
  if (command && event.altKey !== true) {
    if (!event.shiftKey && letter === "a") return { kind: "select-all" }
    if (!event.shiftKey && letter === "d") return { kind: "duplicate" }
    if (letter === "g") return event.shiftKey === true ? { kind: "ungroup" } : { kind: "group" }
    if (letter === "z") return event.shiftKey === true ? { kind: "redo" } : { kind: "undo" }
    if (!event.shiftKey && letter === "y") return { kind: "redo" }
    return null
  }
  if (command || event.altKey === true) return null
  if (event.key === " ") return { kind: "space", down: true }
  if (event.key === "Enter") return { kind: "edit-text" }
  if (event.key === "Delete" || event.key === "Backspace") return { kind: "delete" }
  const nudge = NUDGE[event.key]
  if (nudge !== undefined) {
    const by = event.shiftKey === true ? 10 : 1
    return { kind: "nudge", dx: nudge[0] * by, dy: nudge[1] * by }
  }
  if (event.shiftKey === true) {
    if (event.code === "Digit1") return { kind: "fit" }
    if (event.code === "Digit0") return { kind: "actual" }
    return null
  }
  if (letter === "c") return { kind: "colour" }
  const tool = TOOLS.find((candidate) => TOOL_KEYS[candidate].includes(letter))
  return tool === undefined ? null : { kind: "tool", tool }
}
