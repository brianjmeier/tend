import "../../test-support/test-dom"

import { describe, expect, test } from "bun:test"

import { escapesOwnedSurface, shellCommandOf, type KeyFacts, ownsLetters} from "./keys"

const press = (key: string, mods: Partial<KeyFacts> = {}): KeyFacts => ({
  key,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
})
const cmd = (key: string, mods: Partial<KeyFacts> = {}) => press(key, { metaKey: true, ...mods })

describe("the sheet's letters", () => {
  test("bare R is the rectangle while the focused pane's sheet is open, rename otherwise", () => {
    expect(shellCommandOf({ key: "r", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }, false, true)).toBeNull()
    expect(shellCommandOf({ key: "r", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }, false, false)).toEqual({ kind: "rename" })
    expect(shellCommandOf({ key: "b", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }, false, true)).toEqual({ kind: "sheet" })
  })
})

describe("a focused session row's keys (WK-03)", () => {
  test("⌫ / ⌦ archive only while a row holds focus, never from a field; ⌘E stays ⌘E", () => {
    expect(shellCommandOf(press("Backspace"), false, false, true)).toEqual({ kind: "archive" })
    expect(shellCommandOf(press("Delete"), false, false, true)).toEqual({ kind: "archive" })
    expect(shellCommandOf(press("Backspace"), false, false, false)).toBeNull()
    expect(shellCommandOf(press("Backspace"), false)).toBeNull()
    expect(shellCommandOf(press("Backspace"), true, false, true)).toBeNull()
    expect(shellCommandOf(press("Backspace", { shiftKey: true }), false, false, true)).toBeNull()
    expect(shellCommandOf(press("Backspace", { metaKey: true }), false, false, true)).toBeNull()
    expect(shellCommandOf(cmd("e"), false, false, true)).toEqual({ kind: "archive" })
    expect(shellCommandOf(cmd("e"), false, false, false)).toEqual({ kind: "archive" })
  })
})

describe("the board trail's keys", () => {
  test("⌥← and ⌥→ walk the pane's boards, never from a field, and ⌘[ / ⌘] still walk tabs", () => {
    const alt = (key: string, mods: Partial<KeyFacts> = {}) => press(key, { altKey: true, ...mods })
    expect(shellCommandOf(alt("ArrowLeft"), false)).toEqual({ kind: "place", delta: -1 })
    expect(shellCommandOf(alt("ArrowRight"), false)).toEqual({ kind: "place", delta: 1 })
    expect(shellCommandOf(alt("ArrowLeft"), true)).toBeNull()
    expect(shellCommandOf(alt("ArrowLeft", { shiftKey: true }), false)).toBeNull()
    expect(shellCommandOf(alt("ArrowLeft", { metaKey: true }), false)).toBeNull()
    expect(shellCommandOf(press("ArrowLeft"), false)).toBeNull()
    expect(shellCommandOf(cmd("["), false)).toEqual({ kind: "history", delta: -1 })
    expect(shellCommandOf(cmd("]"), false)).toEqual({ kind: "history", delta: 1 })
  })
})

describe("the shell's keys", () => {
  test("⌘ chords map to their verbs", () => {
    expect(shellCommandOf(cmd("k"), false)).toEqual({ kind: "palette" })
    expect(shellCommandOf(cmd("b"), false)).toEqual({ kind: "sidebar" })
    expect(shellCommandOf(cmd("\\"), false)).toEqual({ kind: "split", edge: "right" })
    expect(shellCommandOf(cmd("\\", { shiftKey: true }), false)).toEqual({ kind: "split", edge: "bottom" })
    expect(shellCommandOf(cmd("|", { shiftKey: true }), false)).toEqual({ kind: "split", edge: "bottom" })
    expect(shellCommandOf(cmd("w"), false)).toEqual({ kind: "close-tab" })
    expect(shellCommandOf(cmd("e"), false)).toEqual({ kind: "archive" })
    expect(shellCommandOf(cmd("3"), false)).toEqual({ kind: "focus-pane", index: 2 })
    expect(shellCommandOf(cmd("]", { shiftKey: true }), false)).toEqual({ kind: "tab", delta: 1 })
    expect(shellCommandOf(cmd("[", { shiftKey: true }), false)).toEqual({ kind: "tab", delta: -1 })
    expect(shellCommandOf(press("w", { ctrlKey: true }), false)).toEqual({ kind: "close-tab" })
  })

  test("⌘⇧B toggles the sheet from anywhere, even a field", () => {
    expect(shellCommandOf(cmd("b", { shiftKey: true }), true)).toEqual({ kind: "sheet" })
    expect(shellCommandOf(cmd("B", { shiftKey: true }), true)).toEqual({ kind: "sheet" })
  })

  test("bare letters fire only outside editable fields", () => {
    expect(shellCommandOf(press("r"), false)).toEqual({ kind: "rename" })
    expect(shellCommandOf(press("b"), false)).toEqual({ kind: "sheet" })
    expect(shellCommandOf(press("r"), true)).toBeNull()
    expect(shellCommandOf(press("b"), true)).toBeNull()
    expect(shellCommandOf(press("R", { shiftKey: true }), false)).toBeNull()
  })

  test("a pi ask's cards own the bare letters like a field does", () => {
    const ask = document.createElement("div")
    ask.dataset.ask = "r1"
    const card = document.createElement("button")
    ask.append(card)
    document.body.append(ask)
    const plain = document.createElement("button")
    document.body.append(plain)
    expect(ownsLetters(card)).toBe(true)
    expect(ownsLetters(plain)).toBe(false)
    expect(ownsLetters(null)).toBe(false)
    ask.remove()
    plain.remove()
  })

  test("only ⌘K and exact ⌘⇧B escape a surface that owns its keys", () => {
    expect(escapesOwnedSurface(cmd("k"))).toBe(true)
    expect(escapesOwnedSurface(cmd("b", { shiftKey: true }))).toBe(true)
    expect(escapesOwnedSurface(cmd("b"))).toBe(false)
    expect(escapesOwnedSurface(press("b"))).toBe(false)
    expect(escapesOwnedSurface(cmd("w"))).toBe(false)
  })

  test("nothing else is a chord", () => {
    expect(shellCommandOf(cmd("z"), false)).toBeNull()
    expect(shellCommandOf(cmd("k", { altKey: true }), false)).toBeNull()
    expect(shellCommandOf(press("x"), false)).toBeNull()
    expect(shellCommandOf(cmd("0"), false)).toBeNull()
  })
})

describe("the two keybinds from the wire round (ledger 5d8c85d5)", () => {
  test("⌘, opens Settings and ⌘⇧R reloads the stations, from a field too; bare , and r do nothing", () => {
    const chord = (key: string, shiftKey = false) => ({ key, metaKey: true, ctrlKey: false, shiftKey, altKey: false })
    expect(shellCommandOf(chord(","), true)).toEqual({ kind: "settings" })
    expect(shellCommandOf(chord("r", true), true)).toEqual({ kind: "reload" })
    expect(shellCommandOf(chord("R", true), false)).toEqual({ kind: "reload" })
    expect(shellCommandOf({ key: ",", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, false)).toBeNull()
    expect(shellCommandOf(chord("r"), false)).toBeNull()
    expect(shellCommandOf(chord(",", true), false)).toBeNull()
    expect(escapesOwnedSurface(chord(","))).toBe(true)
    expect(escapesOwnedSurface(chord("r", true))).toBe(true)
    expect(escapesOwnedSurface(chord("r"))).toBe(false)
  })
})
