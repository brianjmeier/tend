import { describe, expect, test } from "bun:test"

import { screensOf, type Measured, type ScreenWindow } from "./screen"

type Held = { measured: Measured; readonly window: ScreenWindow; readonly changed: () => void; readonly listening: () => number; readonly revealed: () => number }

const MAC: Measured = { width: 1440, height: 900, touch: false, seen: { height: 900, top: 0 } }
const PHONE: Measured = { width: 390, height: 844, touch: true, seen: { height: 844, top: 0 } }
const TABLET_PORTRAIT: Measured = { width: 820, height: 1180, touch: true, seen: { height: 1180, top: 0 } }
const TABLET_LANDSCAPE: Measured = { width: 1180, height: 820, touch: true, seen: { height: 820, top: 0 } }

const controlled = (first: Measured): Held => {
  const listeners = new Set<() => void>()
  let reveals = 0
  const held: Held = {
    measured: first,
    window: {
      measure: () => held.measured,
      onChange: (changed) => {
        listeners.add(changed)
        return () => listeners.delete(changed)
      },
      reveal: () => {
        reveals += 1
      },
    },
    changed: () => listeners.forEach((listener) => listener()),
    listening: () => listeners.size,
    revealed: () => reveals,
  }
  return held
}

const rootOf = (): HTMLElement => document.createElement("div")

const marks = (root: HTMLElement) => ({ phone: root.dataset.phone, tablet: root.dataset.tablet })

const writesTo = (root: HTMLElement): (() => readonly (string | null)[]) => {
  const observer = new MutationObserver(() => {})
  observer.observe(root, { attributes: true })
  return () => observer.takeRecords().map((record) => record.attributeName)
}

describe("the kind of screen", () => {
  test("a Mac's window is the desktop and keeps its panes, whatever its width", () => {
    for (const width of [1440, 900, 640]) {
      const root = rootOf()
      const screens = screensOf(controlled({ ...MAC, width }).window, root)
      expect(screens.now()).toEqual({ kind: "desktop", layout: "panes" })
      expect(marks(root)).toEqual({ phone: undefined, tablet: undefined })
    }
  })

  test("a phone held upright is a phone, shown one pane at a time, and its root says so", () => {
    const root = rootOf()
    const screens = screensOf(controlled(PHONE).window, root)
    expect(screens.now()).toEqual({ kind: "phone", layout: "one" })
    expect(marks(root)).toEqual({ phone: "", tablet: undefined })
  })

  test("a tablet upright is shown one pane at a time; turned on its side, the list stands beside", () => {
    const portrait = rootOf()
    expect(screensOf(controlled(TABLET_PORTRAIT).window, portrait).now()).toEqual({ kind: "tablet", layout: "one" })
    expect(marks(portrait)).toEqual({ phone: undefined, tablet: "" })
    const landscape = rootOf()
    expect(screensOf(controlled(TABLET_LANDSCAPE).window, landscape).now()).toEqual({ kind: "tablet", layout: "beside" })
    expect(marks(landscape)).toEqual({ phone: undefined, tablet: "" })
  })

  test("when the window changes, the marks follow and whoever watches hears once per change of screen", () => {
    const held = controlled(TABLET_PORTRAIT)
    const root = rootOf()
    const screens = screensOf(held.window, root)
    const heard: string[] = []
    const stop = screens.watch(() => heard.push(screens.now().layout))
    held.measured = TABLET_LANDSCAPE
    held.changed()
    held.changed()
    held.measured = PHONE
    held.changed()
    expect(heard).toEqual(["beside", "one"])
    expect(marks(root)).toEqual({ phone: "", tablet: undefined })
    stop()
    held.measured = MAC
    held.changed()
    expect(heard).toEqual(["beside", "one"])
    expect(marks(root)).toEqual({ phone: undefined, tablet: undefined })
  })

  test("the same screen is the same answer, so a reader that compares answers is not told of a change that was not", () => {
    const held = controlled(PHONE)
    const screens = screensOf(held.window, rootOf())
    const first = screens.now()
    held.measured = { ...PHONE, seen: { height: 500, top: 0 } }
    held.changed()
    expect(screens.now()).toBe(first)
  })

  test("stopping lets go of the window and takes the marks off the root", () => {
    const held = controlled(PHONE)
    const root = rootOf()
    const screens = screensOf(held.window, root)
    expect(held.listening()).toBe(1)
    screens.stop()
    expect(held.listening()).toBe(0)
    expect(marks(root)).toEqual({ phone: undefined, tablet: undefined })
    expect(root.style.getPropertyValue("--screen-height")).toBe("")
  })
})

describe("the part of the screen the page may use", () => {
  test("on a touch screen the page is as tall as what is seen, from where it is seen", () => {
    const held = controlled(PHONE)
    const root = rootOf()
    screensOf(held.window, root)
    expect(root.style.getPropertyValue("--screen-height")).toBe("844px")
    expect(root.style.getPropertyValue("--screen-top")).toBe("0px")
    expect(root.style.getPropertyValue("--screen-bottom")).toBe("")
  })

  test("when the keyboard comes up, the page shrinks above it, the home bar's room goes, and the field being written in is kept in view", () => {
    const held = controlled(PHONE)
    const root = rootOf()
    screensOf(held.window, root)
    held.measured = { ...PHONE, seen: { height: 508, top: 12 } }
    held.changed()
    expect(root.style.getPropertyValue("--screen-height")).toBe("508px")
    expect(root.style.getPropertyValue("--screen-top")).toBe("12px")
    expect(root.style.getPropertyValue("--screen-bottom")).toBe("0px")
    expect(held.revealed()).toBe(1)
    held.measured = PHONE
    held.changed()
    expect(root.style.getPropertyValue("--screen-height")).toBe("844px")
    expect(root.style.getPropertyValue("--screen-bottom")).toBe("")
    expect(held.revealed()).toBe(1)
  })

  test("a scroll of what is seen that changes nothing writes nothing to the page's root", () => {
    const held = controlled(PHONE)
    const root = rootOf()
    screensOf(held.window, root)
    const written = writesTo(root)
    held.measured = { ...PHONE }
    held.changed()
    expect(written()).toEqual([])
  })

  test("only what changed is written: a new height is one write, and the screen's mark stays put until the kind of screen changes", () => {
    const held = controlled(TABLET_PORTRAIT)
    const root = rootOf()
    screensOf(held.window, root)
    const written = writesTo(root)
    held.measured = { ...TABLET_PORTRAIT, seen: { height: 1100, top: 0 } }
    held.changed()
    expect(written()).toEqual(["style"])
    expect(root.style.getPropertyValue("--screen-height")).toBe("1100px")
    held.measured = TABLET_LANDSCAPE
    held.changed()
    expect(written()).toEqual(["style"])
    held.measured = PHONE
    held.changed()
    expect(written()).toEqual(["data-tablet", "data-phone", "style"])
    expect(marks(root)).toEqual({ phone: "", tablet: undefined })
  })

  test("a Mac's page is left to its own height", () => {
    const held = controlled(MAC)
    const root = rootOf()
    screensOf(held.window, root)
    held.measured = { ...MAC, seen: { height: 400, top: 0 } }
    held.changed()
    expect(root.style.getPropertyValue("--screen-height")).toBe("")
    expect(held.revealed()).toBe(0)
  })
})
