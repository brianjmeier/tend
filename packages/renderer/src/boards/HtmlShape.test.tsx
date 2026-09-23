/**
 * The HTML shape's document: scriptless and closed to the network; read
 * like a page under the ordinary tools (the wheel scrolls it, presses reach
 * the sheet from anywhere on it, with any pointer); picked under the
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

type Installed = { doc: Document; forwarded: HtmlPointerFacts[]; wheels: HtmlWheelFacts[]; picks: { selector: string; text: string; at: { x: number; y: number } }[]; scrolls: number; handlers: HtmlHandlers; remove: () => void }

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
    /* The locator finds by the same selector, and answers nothing for a
       selector the page no longer holds or cannot parse. */
    expect(htmlFrameOf(doc).locate("#title")).toEqual({ x: 0, y: 0, w: 0, h: 0 })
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

  test("a click on a button and a form's submit do nothing; once removed, nothing is forwarded", () => {
    const it = install(false)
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
    expect(it.picks).toEqual([
      { selector: "#title", text: "Good ideas need room.", at: { x: 12, y: 6 } },
      { selector: "html > body:nth-of-type(1) > p:nth-of-type(1)", text: "A shared place.", at: { x: 30, y: 60 } },
      { selector: "#title", text: "Good ideas need room.", at: { x: 41, y: 8 } },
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
