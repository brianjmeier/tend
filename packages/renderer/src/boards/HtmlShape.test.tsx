/**
 * The HTML shape's document: scriptless and closed to the network; read
 * like a page under the ordinary tools (the wheel and two fingers scroll
 * it, presses reach the sheet from anywhere on it, with any pointer;
 * nothing in it navigates); picked under the
 * Comment tool (a still press of a mouse, a finger or a pencil picks the
 * element; only a mouse or a hovering pencil highlights first); told the
 * sheet's tokens, never a white of its own.
 */

import "../../test-support/test-dom"

import { describe, expect, test } from "bun:test"

import {
  applyHtmlTokens,
  elementTarget,
  htmlDocument,
  htmlFrameOf,
  installHtmlDocument,
  markHtmlDocument,
  scrollDocumentBy,
  wheelStaysInside,
  type HtmlHandlers,
  type HtmlPointerFacts,
  type HtmlWheelFacts,
} from "./HtmlShape"

const parse = (source: string): Document => new window.DOMParser().parseFromString(htmlDocument(source), "text/html")

const PAGE = '<style>h1{color:red}</style><h1 id="title">Good ideas need room.</h1><p>A shared place.</p><button>Go</button>'

/** The document's (0,0) at sheet (100, 50), one document px two sheet px
 *  (the camera at 200%). */
const origin = () => ({ left: 100, top: 50, scale: 2 })

const pointer = (type: string, init: Record<string, unknown>) =>
  new window.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, ...init })

type Installed = { doc: Document; forwarded: HtmlPointerFacts[]; wheels: HtmlWheelFacts[]; picks: { selector: string; text: string; box?: { x: number; y: number; w: number; h: number }; at: { x: number; y: number } }[]; scrolls: number; handlers: HtmlHandlers; remove: () => void }

const install = (picking: boolean, picked?: string): Installed => {
  const doc = parse(PAGE)
  const it: Installed = {
    doc,
    forwarded: [],
    wheels: [],
    picks: [],
    scrolls: 0,
    remove: () => {},
    handlers: {
      picking,
      ...(picked === undefined ? {} : { picked }),
      origin,
      forward: (facts) => it.forwarded.push(facts),
      forwardWheel: (facts) => it.wheels.push(facts),
      onPick: (target, at) => it.picks.push({ ...target, at }),
      onScroll: () => { it.scrolls += 1 },
    },
  }
  it.remove = installHtmlDocument(doc, () => it.handlers)
  return it
}

describe("the document", () => {
  test("strips active content, keeps styles, takes the policy, and imposes neither a white nor a cursor", () => {
    const doc = parse('<meta http-equiv="refresh" content="0;url=https://example.org"><script>alert(1)</script><style>h1{color:red}</style><h1 onclick="alert(1)">Title</h1><a href="https://example.org">Go</a><iframe src="about:blank"></iframe>')
    expect(doc.querySelector("script,iframe,[onclick],[href],meta[http-equiv=refresh]")).toBeNull()
    /* The quieter ways out go too: a namespaced href, a ping, a template
       (a declarative shadow root nothing visits), SVG's timed setters. */
    const quiet = parse('<svg><a xlink:href="https://example.org" href="https://example.org"><text>Go</text></a><set attributeName="href" to="https://example.org"/><animate attributeName="href"/></svg><a ping="https://example.org/p" HREF="https://example.org">Ping</a><template shadowrootmode="open"><a href="https://example.org">Hidden</a><iframe srcdoc="x"></iframe></template>')
    expect(quiet.querySelector("template,set,animate,iframe,[ping],[shadowrootmode]")).toBeNull()
    expect([...quiet.querySelectorAll("*")].flatMap((node) => [...node.attributes].map((attr) => attr.name.toLowerCase()))).not.toContain("xlink:href")
    expect([...quiet.querySelectorAll("*")].flatMap((node) => [...node.attributes].map((attr) => attr.name.toLowerCase()))).not.toContain("href")
    expect(quiet.querySelector("svg text")?.textContent).toBe("Go")
    expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content")).toContain("default-src 'none'")
    const styles = [...doc.querySelectorAll("style")].map((style) => style.textContent ?? "")
    expect(styles.some((css) => css.includes("h1{color:red}"))).toBe(true)
    const defaults = styles.join("\n")
    /* The sheet's tokens, never a literal: the page is surface on ink,
       and the scheme follows the appearance. */
    expect(defaults).toContain("background:var(--tend-surface)")
    expect(defaults).toContain("color:var(--tend-ink)")
    expect(defaults).toContain("color-scheme:var(--tend-scheme)")
    expect(defaults).not.toMatch(/#[0-9a-f]{3,6}|white|color-scheme:light/i)
    /* The crosshair only while picking, and never with !important. */
    expect(defaults).not.toContain("!important")
    expect(defaults).toContain("html[data-tend-picking] *{cursor:crosshair}")
    /* A finger's drag is the sheet's, not a scroll of the page. */
    expect(defaults).toContain("touch-action:none")
  })

  test("the tokens land on the root as --tend-* variables", () => {
    const doc = parse(PAGE)
    applyHtmlTokens(doc, { surface: "#29292d", ink: "#f2f2f4", accent: "#d9b477", "accent-wash": "rgb(217 180 119 / 14%)", scheme: "dark" })
    const root = doc.documentElement
    expect(root.style.getPropertyValue("--tend-surface")).toBe("#29292d")
    expect(root.style.getPropertyValue("--tend-ink")).toBe("#f2f2f4")
    expect(root.style.getPropertyValue("--tend-accent")).toBe("#d9b477")
    expect(root.style.getPropertyValue("--tend-scheme")).toBe("dark")
  })

  test("an element is named by its id when it has one, by its path otherwise, with the words it showed", () => {
    const doc = parse(PAGE)
    const heading = doc.querySelector("h1")!
    expect(elementTarget(heading)).toEqual({ selector: "#title", text: "Good ideas need room." })
    const paragraph = doc.querySelector("p")!
    expect(elementTarget(paragraph).selector).toBe("html > body:nth-of-type(1) > p:nth-of-type(1)")
    expect(doc.querySelector(elementTarget(paragraph).selector)).toBe(paragraph)
    /* The locator finds by the same selector — the box and the words it
       shows now — and answers nothing for a selector the page no longer
       holds or cannot parse. */
    expect(htmlFrameOf(doc).locate("#title")).toEqual({ x: 0, y: 0, w: 0, h: 0, text: "Good ideas need room." })
    expect(htmlFrameOf(doc).locate("#gone")).toBeUndefined()
    expect(htmlFrameOf(doc).locate("#(")).toBeUndefined()
  })
})

describe("under the ordinary tools", () => {
  test("every press, move and release reaches the sheet in its own client space, with the pointer's kind — a mouse, a finger, a pencil", () => {
    const it = install(false)
    const heading = it.doc.querySelector("h1")!
    heading.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 5, buttons: 1 }))
    heading.dispatchEvent(pointer("pointermove", { clientX: 20, clientY: 15, buttons: 1 }))
    heading.dispatchEvent(pointer("pointerup", { clientX: 20, clientY: 15, buttons: 0 }))
    heading.dispatchEvent(pointer("pointerdown", { clientX: 1, clientY: 1, pointerId: 7, pointerType: "touch", buttons: 1 }))
    heading.dispatchEvent(pointer("pointercancel", { clientX: 1, clientY: 1, pointerId: 7, pointerType: "touch" }))
    heading.dispatchEvent(pointer("pointermove", { clientX: 3, clientY: 4, pointerId: 9, pointerType: "pen", buttons: 0, pressure: 0 }))
    expect(it.forwarded.map((facts) => [facts.type, facts.clientX, facts.clientY, facts.pointerType, facts.pointerId])).toEqual([
      ["pointerdown", 120, 60, "mouse", 1],
      ["pointermove", 140, 80, "mouse", 1],
      ["pointerup", 140, 80, "mouse", 1],
      ["pointerdown", 102, 52, "touch", 7],
      ["pointercancel", 102, 52, "touch", 7],
      ["pointermove", 106, 58, "pen", 9],
    ])
    /* Nothing is picked and nothing is highlighted: the page is a page. */
    expect(it.picks).toEqual([])
    expect(it.doc.querySelector("[data-tend-hover],[data-tend-picked]")).toBeNull()
    /* The press is the sheet's: the page takes no focus and no selection. */
    const press = pointer("pointerdown", { clientX: 10, clientY: 5, buttons: 1 })
    heading.dispatchEvent(press)
    expect(press.defaultPrevented).toBe(true)
  })

  test("a click on a button, a middle click, a form's submit, a long press's menu and a drag out do nothing; once removed, nothing is forwarded", () => {
    const it = install(false)
    for (const type of ["click", "auxclick", "contextmenu", "dragstart"]) {
      const event = new window.MouseEvent(type, { bubbles: true, cancelable: true })
      it.doc.querySelector("button")!.dispatchEvent(event)
      expect([type, event.defaultPrevented]).toEqual([type, true])
    }
    const click = new window.MouseEvent("click", { bubbles: true, cancelable: true })
    it.doc.querySelector("button")!.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    it.remove()
    it.doc.querySelector("h1")!.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 5, buttons: 1 }))
    expect(it.forwarded).toEqual([])
  })

  test("a wheel the page can use scrolls it; one it cannot — at its end, ⌘-wheel — reaches the sheet", () => {
    const room = { scrollTop: 0, scrollHeight: 2000, clientHeight: 500, scrollLeft: 0, scrollWidth: 800, clientWidth: 800 }
    expect(wheelStaysInside(room, { deltaX: 0, deltaY: 40 })).toBe(true)
    expect(wheelStaysInside(room, { deltaX: 0, deltaY: -40 })).toBe(false)
    expect(wheelStaysInside({ ...room, scrollTop: 1500 }, { deltaX: 0, deltaY: 40 })).toBe(false)
    expect(wheelStaysInside({ ...room, scrollTop: 1500 }, { deltaX: 0, deltaY: -40 })).toBe(true)
    expect(wheelStaysInside(room, { deltaX: 30, deltaY: 2 })).toBe(false)
    expect(wheelStaysInside({ ...room, scrollWidth: 1600 }, { deltaX: 30, deltaY: 2 })).toBe(true)
    expect(wheelStaysInside({ ...room, scrollHeight: 500 }, { deltaX: 0, deltaY: 40 })).toBe(false)
    /* The parsed page has no room to scroll: its wheel goes to the sheet,
       in the sheet's space, and the page keeps no default. */
    const it = install(false)
    const wheel = new window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40, clientX: 10, clientY: 5 })
    it.doc.querySelector("p")!.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(true)
    expect(it.wheels).toHaveLength(1)
    expect(it.wheels[0]).toMatchObject({ deltaX: 0, deltaY: 40, ctrlKey: false, metaKey: false })
    /* Placed on the sheet: at least the page's own corner (a test DOM's
       wheel carries no place; a browser's does, and it is scaled). */
    expect(it.wheels[0]!.clientX).toBeGreaterThanOrEqual(100)
    expect(it.wheels[0]!.clientY).toBeGreaterThanOrEqual(50)
    const zoom = new window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -10, clientX: 0, clientY: 0, ctrlKey: true })
    it.doc.querySelector("p")!.dispatchEvent(zoom)
    expect(it.wheels[1]).toMatchObject({ deltaY: -10 })
    it.doc.dispatchEvent(new window.Event("scroll"))
    expect(it.scrolls).toBe(1)
  })

  test("two fingers moving together scroll the page while it has room, then pan the sheet; spread apart they are the sheet's pinch; the first finger's press is taken back", () => {
    const room = { scrollTop: 0, scrollHeight: 2000, clientHeight: 500, scrollLeft: 0, scrollWidth: 800, clientWidth: 800 }
    expect(scrollDocumentBy(room, { deltaX: 0, deltaY: 120 })).toEqual({ deltaX: 0, deltaY: 0 })
    expect(room.scrollTop).toBe(120)
    /* At its top already: nothing is taken, all of it is handed back. */
    expect(scrollDocumentBy({ ...room, scrollTop: 0 }, { deltaX: 0, deltaY: -20 })).toEqual({ deltaX: 0, deltaY: -20 })

    const it = install(false)
    const scroller = it.doc.scrollingElement ?? it.doc.documentElement
    /* A page 2000px tall in a 500px box, at its top. */
    const standing = { scrollTop: 0, scrollLeft: 0 }
    for (const [name, value] of [["scrollHeight", 2000], ["clientHeight", 500], ["scrollWidth", 800], ["clientWidth", 800]] as const) {
      Object.defineProperty(scroller, name, { configurable: true, get: () => value })
    }
    Object.defineProperty(scroller, "scrollTop", { configurable: true, get: () => standing.scrollTop, set: (next: number) => { standing.scrollTop = Math.max(0, Math.min(1500, next)) } })
    Object.defineProperty(scroller, "scrollLeft", { configurable: true, get: () => standing.scrollLeft, set: (next: number) => { standing.scrollLeft = next } })
    const body = it.doc.querySelector("p")!
    const finger = (type: string, id: number, x: number, y: number) =>
      body.dispatchEvent(pointer(type, { clientX: x, clientY: y, pointerId: id, pointerType: "touch", buttons: type === "pointerup" ? 0 : 1 }))
    /* The first finger reaches the sheet as a press; the second takes it back. */
    finger("pointerdown", 1, 100, 300)
    expect(it.forwarded.map((facts) => facts.type)).toEqual(["pointerdown"])
    finger("pointerdown", 2, 160, 300)
    expect(it.forwarded.map((facts) => [facts.type, facts.pointerId])).toEqual([["pointerdown", 1], ["pointercancel", 1]])
    /* Both move up together: the page scrolls by the way they moved, and nothing more reaches the sheet. */
    finger("pointermove", 1, 100, 260)
    finger("pointermove", 2, 160, 260)
    finger("pointermove", 1, 100, 200)
    finger("pointermove", 2, 160, 200)
    expect(standing.scrollTop).toBe(100)
    expect(it.forwarded).toHaveLength(2)
    expect(it.wheels).toEqual([])
    /* Down again, past the page's top: the rest pans the sheet, at the fingers' midpoint. */
    finger("pointermove", 1, 100, 340)
    finger("pointermove", 2, 160, 340)
    expect(standing.scrollTop).toBe(0)
    expect(it.wheels).toHaveLength(1)
    /* 140px up in all; the page had 100 of it: the sheet pans by the 40 left. */
    expect(it.wheels[0]).toMatchObject({ deltaX: 0, deltaY: -40, ctrlKey: false, clientX: 100 + 130 * 2, clientY: 50 + 340 * 2 })
    /* One lifts: the other is spent until it lifts too. */
    finger("pointerup", 2, 160, 340)
    finger("pointermove", 1, 120, 360)
    finger("pointerup", 1, 120, 360)
    expect(it.forwarded).toHaveLength(2)
    expect(standing.scrollTop).toBe(0)

    /* Spread apart: the sheet's pinch, both fingers landing on it where they stand. */
    const again = install(false)
    const heading = again.doc.querySelector("h1")!
    const touch = (type: string, id: number, x: number, y: number) =>
      heading.dispatchEvent(pointer(type, { clientX: x, clientY: y, pointerId: id, pointerType: "touch", buttons: type === "pointerup" ? 0 : 1 }))
    touch("pointerdown", 1, 100, 100)
    touch("pointerdown", 2, 140, 100)
    touch("pointermove", 2, 170, 100)
    expect(again.forwarded.map((facts) => [facts.type, facts.pointerId, facts.clientX, facts.clientY])).toEqual([
      ["pointerdown", 1, 300, 250],
      ["pointercancel", 1, 300, 250],
      ["pointerdown", 1, 300, 250],
      ["pointerdown", 2, 440, 250],
      ["pointermove", 2, 440, 250],
    ])
    touch("pointermove", 2, 190, 100)
    touch("pointerup", 2, 190, 100)
    /* One lifts: both lift on the sheet, so its pinch ends whole and the
       next finger is a finger again; the one still down is spent. */
    expect(again.forwarded.slice(5).map((facts) => [facts.type, facts.pointerId, facts.clientX])).toEqual([["pointermove", 2, 480], ["pointerup", 2, 480], ["pointerup", 1, 300]])
    touch("pointermove", 1, 110, 100)
    touch("pointerup", 1, 110, 100)
    expect(again.forwarded).toHaveLength(8)
    touch("pointerdown", 1, 100, 100)
    expect(again.forwarded.at(-1)).toMatchObject({ type: "pointerdown", pointerId: 1 })
    expect(again.wheels).toEqual([])
  })
})

describe("under the Comment tool", () => {
  test("a still press picks the element under it — a mouse, a finger, a pencil alike — and nothing reaches the sheet", () => {
    const it = install(true)
    const heading = it.doc.querySelector("h1")!
    const paragraph = it.doc.querySelector("p")!
    heading.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 5, buttons: 1 }))
    heading.dispatchEvent(pointer("pointerup", { clientX: 12, clientY: 6, buttons: 0 }))
    paragraph.dispatchEvent(pointer("pointerdown", { clientX: 30, clientY: 60, pointerId: 7, pointerType: "touch", buttons: 1 }))
    paragraph.dispatchEvent(pointer("pointerup", { clientX: 30, clientY: 60, pointerId: 7, pointerType: "touch", buttons: 0 }))
    heading.dispatchEvent(pointer("pointerdown", { clientX: 40, clientY: 8, pointerId: 9, pointerType: "pen", buttons: 1, pressure: 0.5 }))
    heading.dispatchEvent(pointer("pointerup", { clientX: 41, clientY: 8, pointerId: 9, pointerType: "pen", buttons: 0 }))
    /* Each pick carries the element's box at the press (the test DOM lays
       every element at the corner), so the pin keeps its place inside it. */
    const box = { x: 0, y: 0, w: 0, h: 0 }
    expect(it.picks).toEqual([
      { selector: "#title", text: "Good ideas need room.", box, at: { x: 12, y: 6 } },
      { selector: "html > body:nth-of-type(1) > p:nth-of-type(1)", text: "A shared place.", box, at: { x: 30, y: 60 } },
      { selector: "#title", text: "Good ideas need room.", box, at: { x: 41, y: 8 } },
    ])
    expect(it.forwarded).toEqual([])
    /* A press that travels is not a pick. */
    heading.dispatchEvent(pointer("pointerdown", { clientX: 10, clientY: 5, buttons: 1 }))
    heading.dispatchEvent(pointer("pointerup", { clientX: 40, clientY: 5, buttons: 0 }))
    expect(it.picks).toHaveLength(3)
  })

  test("a mouse or a hovering pencil highlights the element under it; a finger never; the picked element wears its own ring", () => {
    const it = install(true, "#title")
    markHtmlDocument(it.doc, it.handlers)
    const heading = it.doc.querySelector("h1")!
    const paragraph = it.doc.querySelector("p")!
    expect(heading.hasAttribute("data-tend-picked")).toBe(true)
    expect(it.doc.documentElement.hasAttribute("data-tend-picking")).toBe(true)
    paragraph.dispatchEvent(pointer("pointermove", { clientX: 30, clientY: 60, buttons: 0 }))
    expect(paragraph.hasAttribute("data-tend-hover")).toBe(true)
    /* The picked element is never doubly marked. */
    heading.dispatchEvent(pointer("pointermove", { clientX: 10, clientY: 5, buttons: 0 }))
    expect(paragraph.hasAttribute("data-tend-hover")).toBe(false)
    expect(heading.hasAttribute("data-tend-hover")).toBe(false)
    /* A finger's move is no hover. */
    paragraph.dispatchEvent(pointer("pointermove", { clientX: 30, clientY: 60, pointerId: 7, pointerType: "touch", buttons: 1 }))
    expect(paragraph.hasAttribute("data-tend-hover")).toBe(false)
    /* A pencil in the air hovers; a pencil pressed down does not. */
    paragraph.dispatchEvent(pointer("pointermove", { clientX: 30, clientY: 60, pointerId: 9, pointerType: "pen", buttons: 0 }))
    expect(paragraph.hasAttribute("data-tend-hover")).toBe(true)
    it.doc.dispatchEvent(pointer("pointerleave", { clientX: -1, clientY: -1 }))
    expect(paragraph.hasAttribute("data-tend-hover")).toBe(false)
    /* Leaving the tool clears every mark. */
    it.handlers = { ...it.handlers, picking: false }
    markHtmlDocument(it.doc, it.handlers)
    expect(it.doc.querySelector("[data-tend-hover],[data-tend-picked]")).toBeNull()
    expect(it.doc.documentElement.hasAttribute("data-tend-picking")).toBe(false)
  })
})
