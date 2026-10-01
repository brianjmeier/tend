import { describe, expect, test } from "bun:test"

import { sheetCommandOf } from "./sheet-keys"

describe("the sheet's keys", () => {
  test("Esc clears; ⌘A ⌘D ⌘Z ⌘⇧Z; Delete; the tool letters only outside a field", () => {
    expect(sheetCommandOf({ key: "Escape" }, false)).toEqual({ kind: "escape" })
    expect(sheetCommandOf({ key: "a", metaKey: true }, false)).toEqual({ kind: "select-all" })
    expect(sheetCommandOf({ key: "d", metaKey: true }, false)).toEqual({ kind: "duplicate" })
    expect(sheetCommandOf({ key: "g", metaKey: true }, false)).toEqual({ kind: "group" })
    expect(sheetCommandOf({ key: "G", metaKey: true, shiftKey: true }, false)).toEqual({ kind: "ungroup" })
    expect(sheetCommandOf({ key: "g", metaKey: true }, true)).toBeNull()
    expect(sheetCommandOf({ key: "z", metaKey: true }, false)).toEqual({ kind: "undo" })
    expect(sheetCommandOf({ key: "z", metaKey: true, shiftKey: true }, false)).toEqual({ kind: "redo" })
    expect(sheetCommandOf({ key: "Delete" }, false)).toEqual({ kind: "delete" })
    expect(sheetCommandOf({ key: "Backspace" }, false)).toEqual({ kind: "delete" })
    expect(sheetCommandOf({ key: "r" }, false)).toEqual({ kind: "tool", tool: "rect" })
    expect(sheetCommandOf({ key: "P" }, false)).toEqual({ kind: "tool", tool: "path" })
    expect(sheetCommandOf({ key: "v" }, false)).toEqual({ kind: "tool", tool: "select" })
    /* Excalidraw's digits, pen.ts's TOOL_KEYS: 1 select, 2 rect … 9 smart; 0 is no tool. */
    expect(sheetCommandOf({ key: "1" }, false)).toEqual({ kind: "tool", tool: "select" })
    expect(sheetCommandOf({ key: "2" }, false)).toEqual({ kind: "tool", tool: "rect" })
    expect(sheetCommandOf({ key: "8" }, false)).toEqual({ kind: "tool", tool: "text" })
    expect(sheetCommandOf({ key: "9" }, false)).toEqual({ kind: "tool", tool: "smart" })
    expect(sheetCommandOf({ key: "0" }, false)).toBeNull()
    expect(sheetCommandOf({ key: "x" }, false)).toBeNull()
    expect(sheetCommandOf({ key: "c" }, false)).toEqual({ kind: "colour" })
    /* N is the Comment tool — the one letter the strip had free. */
    expect(sheetCommandOf({ key: "n" }, false)).toEqual({ kind: "tool", tool: "comment" })
    expect(sheetCommandOf({ key: "N" }, false)).toEqual({ kind: "tool", tool: "comment" })
    expect(sheetCommandOf({ key: " " }, false)).toEqual({ kind: "space", down: true })
    expect(sheetCommandOf({ key: "Enter" }, false)).toEqual({ kind: "edit-text" })
    expect(sheetCommandOf({ key: "ArrowLeft", shiftKey: true }, false)).toEqual({ kind: "nudge", dx: -10, dy: 0 })
    expect(sheetCommandOf({ key: "!", code: "Digit1", shiftKey: true }, false)).toEqual({ kind: "fit" })
  })

  test("inside an editable field nothing bare fires, not even Esc — the field owns it", () => {
    expect(sheetCommandOf({ key: "r" }, true)).toBeNull()
    expect(sheetCommandOf({ key: "Escape" }, true)).toBeNull()
    expect(sheetCommandOf({ key: "Delete" }, true)).toBeNull()
    expect(sheetCommandOf({ key: "a", metaKey: true }, true)).toBeNull()
  })

  test("on a choice (a select) only the history chords reach the sheet: its letters, arrows, Delete and Esc stay the select's (BD-58)", () => {
    expect(sheetCommandOf({ key: "z", metaKey: true }, "choice")).toEqual({ kind: "undo" })
    expect(sheetCommandOf({ key: "z", ctrlKey: true }, "choice")).toEqual({ kind: "undo" })
    expect(sheetCommandOf({ key: "Z", metaKey: true, shiftKey: true }, "choice")).toEqual({ kind: "redo" })
    expect(sheetCommandOf({ key: "y", ctrlKey: true }, "choice")).toEqual({ kind: "redo" })
    expect(sheetCommandOf({ key: "a", metaKey: true }, "choice")).toBeNull()
    expect(sheetCommandOf({ key: "d", metaKey: true }, "choice")).toBeNull()
    expect(sheetCommandOf({ key: "z", metaKey: true, altKey: true }, "choice")).toBeNull()
    expect(sheetCommandOf({ key: "t" }, "choice")).toBeNull()
    expect(sheetCommandOf({ key: "ArrowDown" }, "choice")).toBeNull()
    expect(sheetCommandOf({ key: "Delete" }, "choice")).toBeNull()
    expect(sheetCommandOf({ key: "Escape" }, "choice")).toBeNull()
  })

  test("⌘ chords the sheet does not own, and ⌥ anything, pass", () => {
    expect(sheetCommandOf({ key: "k", metaKey: true }, false)).toBeNull()
    expect(sheetCommandOf({ key: "r", altKey: true }, false)).toBeNull()
    expect(sheetCommandOf({ key: "b", metaKey: true, shiftKey: true }, false)).toBeNull()
  })
})
