import "../../test-support/dom"

import { describe, expect, test } from "bun:test"

import { COMPOSER_KEYS, escapesOwnedSurface, KEY_ROWS, ownsLetters, printedFor, printedForBox, shellCommandOf, shortcutOf, SHORTCUTS, writesText, type KeyFacts, type Where } from "./keys"

const press = (key: string, mods: Partial<KeyFacts> = {}): KeyFacts => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, repeat: false, ...mods })
const cmd = (key: string, mods: Partial<KeyFacts> = {}) => press(key, { metaKey: true, ...mods })

const PAGE: Where = { letters: false, owner: "page", row: false, garden: false, opens: false }
const TEXT: Where = { letters: true, owner: "page", row: false, garden: false, opens: false }
const ROW: Where = { letters: false, owner: "page", row: true, garden: false, opens: false }
const DIALOG: Where = { letters: true, owner: "dialog", row: false, garden: false, opens: false }
const PALETTE: Where = { letters: true, owner: "palette", row: false, garden: false, opens: false }

describe("the shell's keys", () => {
  test("⌘ chords map to their verbs, and Ctrl stands for ⌘", () => {
    expect(shellCommandOf(cmd("k"), PAGE)).toEqual({ kind: "palette" })
    expect(shellCommandOf(cmd("b"), PAGE)).toEqual({ kind: "sidebar" })
    expect(shellCommandOf(cmd("\\"), PAGE)).toEqual({ kind: "split", edge: "right" })
    expect(shellCommandOf(cmd("\\", { shiftKey: true }), PAGE)).toEqual({ kind: "split", edge: "bottom" })
    expect(shellCommandOf(cmd("|", { shiftKey: true }), PAGE)).toEqual({ kind: "split", edge: "bottom" })
    expect(shellCommandOf(cmd("w"), PAGE)).toEqual({ kind: "close-tab" })
    expect(shellCommandOf(cmd("e"), PAGE)).toEqual({ kind: "archive" })
    expect(shellCommandOf(cmd("3"), PAGE)).toEqual({ kind: "focus-pane", index: 2 })
    expect(shellCommandOf(cmd("9"), PAGE)).toEqual({ kind: "focus-pane", index: 8 })
    expect(shellCommandOf(cmd("]", { shiftKey: true }), PAGE)).toEqual({ kind: "tab", delta: 1 })
    expect(shellCommandOf(cmd("}", { shiftKey: true }), PAGE)).toEqual({ kind: "tab", delta: 1 })
    expect(shellCommandOf(cmd("[", { shiftKey: true }), PAGE)).toEqual({ kind: "tab", delta: -1 })
    expect(shellCommandOf(cmd("["), PAGE)).toEqual({ kind: "history", delta: -1 })
    expect(shellCommandOf(cmd("]"), PAGE)).toEqual({ kind: "history", delta: 1 })
    expect(shellCommandOf(press("w", { ctrlKey: true }), PAGE)).toEqual({ kind: "close-tab" })
  })

  test("⌘ chords work from a text box, but not from inside a dialog", () => {
    expect(shellCommandOf(cmd("w"), TEXT)).toEqual({ kind: "close-tab" })
    expect(shellCommandOf(cmd("\\"), TEXT)).toEqual({ kind: "split", edge: "right" })
    expect(shellCommandOf(cmd("w"), DIALOG)).toBeNull()
    expect(shellCommandOf(cmd("b"), DIALOG)).toBeNull()
    expect(shellCommandOf(cmd("w"), PALETTE)).toBeNull()
  })

  test("⌘N starts a Tendy, from a text box too, but not from inside a dialog; ⌥N is no chord", () => {
    expect([shellCommandOf(cmd("n"), PAGE), shellCommandOf(cmd("n"), TEXT), shellCommandOf(cmd("N"), TEXT)]).toEqual([{ kind: "start", noGarden: "home" }, { kind: "start", noGarden: "home" }, { kind: "start", noGarden: "home" }])
    expect([shellCommandOf(cmd("n"), DIALOG), shellCommandOf(press("n", { altKey: true }), PAGE)]).toEqual([null, null])
  })

  test("⌘T shows Home in a tab, from a text box too, but not from inside a dialog; ⌥T is no chord", () => {
    expect([shellCommandOf(cmd("t"), PAGE), shellCommandOf(cmd("t"), TEXT), KEY_ROWS.find((row) => row.keys.printed === "⌘T")?.words]).toEqual([{ kind: "new-tab" }, { kind: "new-tab" }, "Show Home in a tab"])
    expect([shellCommandOf(cmd("t"), DIALOG), shellCommandOf(press("t", { altKey: true }), PAGE)]).toEqual([null, null])
  })

  test("⌘K answers from the palette, to close it, but not while another dialog owns the keys", () => {
    expect(shellCommandOf(cmd("k"), PALETTE)).toEqual({ kind: "palette" })
    expect(shellCommandOf(cmd("k"), DIALOG)).toBeNull()
  })

  test("⌘, opens Settings and ⌘⇧R reloads, from anywhere, a dialog too; bare , and ⌘R do nothing", () => {
    expect(shellCommandOf(cmd(","), DIALOG)).toEqual({ kind: "settings" })
    expect(shellCommandOf(cmd("r", { shiftKey: true }), DIALOG)).toEqual({ kind: "reload" })
    expect(shellCommandOf(cmd("R", { shiftKey: true }), PAGE)).toEqual({ kind: "reload" })
    expect(shellCommandOf(press(","), PAGE)).toBeNull()
    expect(shellCommandOf(cmd("r"), PAGE)).toBeNull()
    expect(shellCommandOf(cmd(",", { shiftKey: true }), PAGE)).toBeNull()
  })

  test("only ⌘, and ⌘⇧R escape a surface that owns its keys", () => {
    const escaping = SHORTCUTS.filter(escapesOwnedSurface).map((each) => each.keys.printed)
    expect(escaping).toEqual(["⌘,", "⌘⇧R"])
  })

  test("bare R renames, only outside a text box or an ask, and never shifted", () => {
    expect(shellCommandOf(press("r"), PAGE)).toEqual({ kind: "rename" })
    expect(shellCommandOf(press("R"), PAGE)).toEqual({ kind: "rename" })
    expect(shellCommandOf(press("r"), TEXT)).toBeNull()
    expect(shellCommandOf(press("R", { shiftKey: true }), PAGE)).toBeNull()
    expect(shellCommandOf(press("r"), DIALOG)).toBeNull()
  })

  test("⌫ / ⌦ archive and ⌘↵ opens beside only while a row holds focus, never from a field; ⌘E stays ⌘E", () => {
    expect(shellCommandOf(press("Backspace"), ROW)).toEqual({ kind: "archive" })
    expect(shellCommandOf(press("Delete"), ROW)).toEqual({ kind: "archive" })
    expect(shellCommandOf(press("Backspace"), PAGE)).toBeNull()
    expect(shellCommandOf(press("Backspace"), { ...ROW, letters: true })).toBeNull()
    expect(shellCommandOf(press("Backspace", { shiftKey: true }), ROW)).toBeNull()
    expect(shellCommandOf(press("Backspace", { metaKey: true }), ROW)).toBeNull()
    expect(shellCommandOf(cmd("Enter"), ROW)).toEqual({ kind: "beside" })
    expect(shellCommandOf(cmd("Enter"), PAGE)).toBeNull()
    expect(shellCommandOf(cmd("e"), ROW)).toEqual({ kind: "archive" })
  })

  test("a held key repeats only stepping tabs and history", () => {
    expect(shellCommandOf(cmd("k", { repeat: true }), PAGE)).toBeNull()
    expect(shellCommandOf(cmd("w", { repeat: true }), PAGE)).toBeNull()
    expect(shellCommandOf(cmd("]", { shiftKey: true, repeat: true }), PAGE)).toEqual({ kind: "tab", delta: 1 })
    expect(shellCommandOf(cmd("[", { repeat: true }), PAGE)).toEqual({ kind: "history", delta: -1 })
  })

  test("nothing else is a chord: ⌥ with anything, ⌘0, ⌘Z, a bare letter that is not R", () => {
    expect(shellCommandOf(cmd("z"), PAGE)).toBeNull()
    expect(shellCommandOf(cmd("k", { altKey: true }), PAGE)).toBeNull()
    expect(shellCommandOf(cmd("k", { shiftKey: true }), PAGE)).toBeNull()
    expect(shellCommandOf(press("ArrowLeft", { altKey: true }), PAGE)).toBeNull()
    expect(shellCommandOf(press("x"), PAGE)).toBeNull()
    expect(shellCommandOf(press("b"), PAGE)).toBeNull()
    expect(shellCommandOf(cmd("0"), PAGE)).toBeNull()
  })

  test("every shell shortcut in the table is answered by the key it prints, and no two shell shortcuts share a key", () => {
    const shell = SHORTCUTS.filter((each) => !COMPOSER_KEYS.includes(each))
    const pressOf = (mods: string, key: string): KeyFacts => press(key, { metaKey: mods !== "none", shiftKey: mods === "⌘⇧" })
    for (const shortcut of shell) {
      for (const key of shortcut.keys.keys) expect(shortcutOf(pressOf(shortcut.keys.mods, key))).toBe(shortcut)
    }
    const chords = shell.flatMap((each) => each.keys.keys.map((key) => `${each.keys.mods}+${key}`))
    expect(new Set(chords).size).toBe(chords.length)
  })

  test("the composer's keys are in the one table but the shell never answers them: they belong to the box and the conversation", () => {
    expect(COMPOSER_KEYS.every((each) => SHORTCUTS.includes(each) && each.group === "Composer")).toBe(true)
    for (const where of [PAGE, TEXT, ROW]) {
      expect([press("Enter"), cmd("s"), press("Tab"), press("ArrowUp"), press("ArrowUp", { altKey: true }), press("Escape")].map((key) => shellCommandOf(key, where))).toEqual([null, null, null, null, null, null])
    }
    expect(shellCommandOf(cmd("Enter"), ROW)).toEqual({ kind: "beside" })
  })

  test("in the garden's body the design's single keys act: talk on S, start, the kit, the sidebar, the jump, along a tie, Tend on T, out, and the arrows; N does nothing", () => {
    const GARDEN: Where = { letters: false, owner: "page", row: false, garden: true, opens: false }
    expect(shellCommandOf(press("n"), GARDEN)).toBeNull()
    expect(["s", "c", "k", "[", "/", "l", "t", "Escape"].map((key) => shellCommandOf(press(key), GARDEN))).toEqual([
      { kind: "talk" },
      { kind: "start", noGarden: "nothing" },
      { kind: "kit" },
      { kind: "sidebar" },
      { kind: "palette" },
      { kind: "along" },
      { kind: "next" },
      { kind: "out" },
    ])
    expect(["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"].map((key) => shellCommandOf(press(key), GARDEN))).toEqual([
      { kind: "move", direction: "left" },
      { kind: "move", direction: "up" },
      { kind: "move", direction: "right" },
      { kind: "move", direction: "down" },
    ])
    expect(shellCommandOf(press("ArrowDown", { repeat: true }), GARDEN)).toEqual({ kind: "move", direction: "down" })
    expect(shellCommandOf(press("Enter"), GARDEN)).toBeNull()
  })

  test("the single keys act only in the garden's body: never in a text box, a row of the tree, a dialog or anywhere else on the page", () => {
    const TYPING: Where = { letters: true, owner: "page", row: false, garden: true, opens: false }
    const HELD: Where = { letters: false, owner: "dialog", row: false, garden: true, opens: false }
    for (const where of [PAGE, TEXT, ROW, DIALOG, PALETTE, TYPING, HELD]) {
      expect(["s", "c", "k", "[", "/", "l", "t", "Escape", "ArrowDown"].map((key) => shellCommandOf(press(key), where))).toEqual([null, null, null, null, null, null, null, null, null])
    }
  })

  test("Enter or Space opens a stop that is not a press itself, and Enter on a picked option answers", () => {
    const OPENS: Where = { letters: false, owner: "page", row: false, garden: true, opens: true }
    expect(shellCommandOf(press("Enter"), OPENS)).toEqual({ kind: "open" })
    expect(shellCommandOf(press(" "), OPENS)).toEqual({ kind: "open" })
    expect(shellCommandOf(press("Enter"), { ...OPENS, owner: "dialog" })).toBeNull()
  })

  test("Settings lists the garden's keys with the rest, commenting on what is selected among them under M", () => {
    const garden = KEY_ROWS.filter((row) => row.group === "Garden").map((row) => `${row.keys.printed} ${row.words}`)
    expect(garden).toEqual([
      "R Rename",
      "S Say something to this garden's Tendy",
      "C Start a Tendy",
      "K The kit",
      "[ Hide or show the sidebar",
      "/ Jump to…",
      "L Along a tie",
      "T Tend",
      "Esc Stop the run, put talk away, or step out",
      "← ↑ → ↓ Move between what is here",
      "↵ · Space Open what is focused",
      "M Comment on what is selected",
    ])
  })

  test("an ask's cards own the bare letters like a field does; a text area writes text, a button does not", () => {
    const ask = document.createElement("div")
    ask.dataset.ask = "r1"
    const card = document.createElement("button")
    ask.append(card)
    const plain = document.createElement("button")
    const box = document.createElement("textarea")
    document.body.append(ask, plain, box)
    expect(ownsLetters(card)).toBe(true)
    expect(ownsLetters(plain)).toBe(false)
    expect(ownsLetters(box)).toBe(true)
    expect(ownsLetters(null)).toBe(false)
    expect(writesText(box)).toBe(true)
    expect(writesText(plain)).toBe(false)
    ask.remove()
    plain.remove()
    box.remove()
  })
})

test("a box command's key is found by the command's name in the keys table, whatever its row", () => {
  expect([printedForBox("send"), printedForBox("follow-up"), printedForBox("queue"), printedForBox("stash"), printedForBox("abort")]).toEqual(["↵", "⌘↵", "Tab", "⌘S", "Esc"])
})

test("a press names its own chord, whatever the rows' order: Start a Tendy's press says ⌘N and the garden's says C; a chord two rows or none answer is no press's key", () => {
  expect([printedFor("start", "⌘"), printedFor("start", "none"), printedFor("palette", "⌘"), printedFor("palette", "none")]).toEqual(["⌘N", "C", "⌘K", "/"])
  expect(() => printedFor("history", "⌘")).toThrow()
  expect(() => printedFor("start", "⌥")).toThrow()
})
