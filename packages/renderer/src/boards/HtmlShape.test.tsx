
import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, waitFor } from "../../test-support/render"

import { BOARD_COLORS } from "../../../boards/src/board-geometry"
import type { BoardGoMark } from "../../../kit/src/board"

import {
  applyHtmlTokens,
  elementTarget,
  fillHtmlDocument,
  HTML_PAGE_MAX_PX,
  HTML_SHELL,
  HtmlShape,
  htmlFrameOf,
  isHtmlShell,
  markBoardLinks,
  markHtmlDocument,
  NO_PAGE_DIAGRAMS,
  PLAIN_GOES,
  placeHtmlDocument,
  sanitizeHtml,
  type HtmlFrame,
  type HtmlLayout,
  type HtmlPoint,
  type HtmlShapeHooks,
} from "./HtmlShape"

afterEach(cleanup)

const parse = (source: string): Document => {
  const doc = new window.DOMParser().parseFromString(HTML_SHELL, "text/html")
  fillHtmlDocument(doc, source)
  return doc
}

const PAGE = '<style>h1{color:red}</style><h1 id="title">Good ideas need room.</h1><p>A shared place.</p><button>Go</button>'

const laidOut = (at: (doc: Document, point: HtmlPoint) => Element | null) => {
  const watching: { doc: Document; report: (height: number) => void }[] = []
  const stopped: Document[] = []
  const layout: HtmlLayout = {
    watchHeight: (doc, report) => {
      watching.push({ doc, report })
      return () => stopped.push(doc)
    },
    elementAt: at,
  }
  return { layout, watching, stopped }
}

const byRows = (doc: Document, point: HtmlPoint): Element | null => {
  if (point.y < 0) return null
  if (point.y < 40) return doc.querySelector("h1")
  if (point.y < 80) return doc.querySelector("p")
  return doc.body
}

const shapeHooks = (layout: HtmlLayout, heights: number[], frames: (HtmlFrame | undefined)[]): HtmlShapeHooks => ({
  goes: PLAIN_GOES,
  picking: false,
  layout,
  diagrams: NO_PAGE_DIAGRAMS,
  onHeight: (height) => heights.push(height),
  onFrame: (frame) => frames.push(frame),
})

describe("the document", () => {
  test("strips active content, keeps styles, takes the policy, and imposes neither a white nor a cursor", () => {
    const doc = parse('<meta http-equiv="refresh" content="0;url=https://example.org"><script>alert(1)</script><style>h1{color:red}</style><h1 onclick="alert(1)">Title</h1><a href="https://example.org">Go</a><iframe src="about:blank"></iframe>')
    expect(doc.querySelector("script,iframe,[onclick],[href],meta[http-equiv=refresh]")).toBeNull()
    const quiet = parse('<svg><a xlink:href="https://example.org" href="https://example.org"><text>Go</text></a><set attributeName="href" to="https://example.org"/><animate attributeName="href"/></svg><a ping="https://example.org/p" HREF="https://example.org">Ping</a><template shadowrootmode="open"><a href="https://example.org">Hidden</a><iframe srcdoc="x"></iframe></template>')
    expect(quiet.querySelector("template,set,animate,iframe,[ping],[shadowrootmode]")).toBeNull()
    expect([...quiet.querySelectorAll("*")].flatMap((node) => [...node.attributes].map((attr) => attr.name.toLowerCase()))).not.toContain("xlink:href")
    expect([...quiet.querySelectorAll("*")].flatMap((node) => [...node.attributes].map((attr) => attr.name.toLowerCase()))).not.toContain("href")
    expect(quiet.querySelector("svg text")?.textContent).toBe("Go")
    expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content")).toContain("default-src 'none'")
    const styles = [...doc.querySelectorAll("style")].map((style) => style.textContent ?? "")
    expect(styles.some((css) => css.includes("h1{color:red}"))).toBe(true)
    const defaults = styles.join("\n")
    expect(defaults).toContain("background:var(--tend-surface)")
    expect(defaults).toContain("color:var(--tend-ink)")
    expect(defaults).toContain("color-scheme:var(--tend-scheme)")
    expect(defaults).not.toMatch(/#[0-9a-f]{3,6}|white(?!-space)|color-scheme:light/i)
    expect(defaults).not.toContain("!important")
    expect(defaults).toContain("overflow:hidden")
    expect(HTML_SHELL).not.toContain("<h1")
  })

  test("is built from the sanitizer's own nodes, never from markup parsed twice: text a first parse holds inert stays text in the frame", async () => {
    const payload = '<form><math><mtext></form><form><mglyph><style></math><a href="https://evil.example/">x</a><img src="https://evil.example/px.png"></style></mglyph></mtext></math></form><h1 id="title">Kept</h1>'
    const doc = parse(payload)
    expect(doc.querySelector("[href],[action],a")).toBeNull()
    expect(doc.querySelector("style:not([data-tend-own])")?.textContent).toContain('<a href="https://evil.example/">')
    expect(doc.querySelector("#title")?.textContent).toBe("Kept")
    const view = render(<HtmlShape html={payload} title="landing" {...shapeHooks(laidOut(byRows).layout, [], [])} />)
    const frame = view.container.querySelector("iframe") as HTMLIFrameElement
    expect(frame.getAttribute("srcdoc")).toBe(HTML_SHELL)
    expect(frame.getAttribute("srcdoc")).not.toContain("evil.example")
    await waitFor(() => expect(frame.contentDocument?.querySelector("#title")?.textContent).toBe("Kept"))
    const loaded = frame.contentDocument!
    expect(isHtmlShell(loaded)).toBe(true)
    expect(loaded.querySelector("[href],a")).toBeNull()
    expect(loaded.querySelector('meta[http-equiv="Content-Security-Policy"]')).not.toBeNull()
    view.rerender(<HtmlShape html='<body class="dark"><h1 id="title">Rewritten</h1></body>' title="landing" {...shapeHooks(laidOut(byRows).layout, [], [])} />)
    await waitFor(() => expect(frame.contentDocument?.querySelector("#title")?.textContent).toBe("Rewritten"))
    expect(frame.contentDocument).toBe(loaded)
    expect(loaded.querySelectorAll("h1")).toHaveLength(1)
    expect(loaded.body.className).toBe("dark")
    expect(loaded.querySelectorAll("style[data-tend-own]")).toHaveLength(1)
  })

  test("a document whose named elements shadow its builtins is still filled, marked and picked: every builtin is read through the prototype", () => {
    const doc = parse('<img name="addEventListener"><form name="querySelectorAll" id="f"><input name="localName"><input name="parentElement"><input name="id"><input name="attributes"></form><h1 id="title">Good ideas need room.</h1>')
    const plant = (object: object, names: readonly string[]) => {
      for (const name of names) Object.defineProperty(object, name, { configurable: true, value: document.createElement("img") })
    }
    plant(doc, ["addEventListener", "removeEventListener", "querySelectorAll", "querySelector", "scrollingElement", "importNode", "createElement"])
    const form = doc.getElementsByTagName("form")[0] as HTMLFormElement
    plant(form, ["localName", "parentElement", "attributes", "getBoundingClientRect", "setAttribute", "removeAttribute", "children", "childNodes", "ownerDocument"])
    fillHtmlDocument(doc, '<img name="addEventListener"><form name="querySelectorAll" id="f"><input name="localName"></form><h1 id="title">Good ideas need room.</h1>')
    expect(isHtmlShell(doc)).toBe(true)
    markHtmlDocument(doc, { picking: true, picked: "#title" })
    const heading = [...doc.getElementsByTagName("h1")][0]!
    expect(heading.hasAttribute("data-tend-picked")).toBe(true)
    const again = doc.getElementsByTagName("form")[0] as HTMLFormElement
    plant(again, ["localName", "parentElement", "attributes", "getBoundingClientRect", "setAttribute", "removeAttribute", "children", "childNodes", "ownerDocument"])
    const frame = htmlFrameOf(doc, laidOut((_, point) => (point.y < 10 ? again : heading)).layout)
    expect([frame.pick({ x: 4, y: 4 })?.selector, frame.pick({ x: 10, y: 20 })?.selector]).toEqual(["#f", "#title"])
    frame.hover({ x: 4, y: 4 })
    expect(again.hasAttribute("data-tend-hover")).toBe(true)
  })

  test("an attribute name the parser keeps and the DOM refuses (`<body =x>`) is dropped: the page is filled, its other attributes carried, and its elements still picked", () => {
    const parsed = sanitizeHtml('<html lang="en"><body class="hero"><h1 id="title">Kept</h1></body></html>')
    parsed.body.setAttributeNode(parsed.createAttribute("=x"))
    parsed.documentElement.setAttributeNode(parsed.createAttribute('"y"'))
    expect(() => document.createElement("div").setAttribute("=x", "")).toThrow()
    const doc = new window.DOMParser().parseFromString(HTML_SHELL, "text/html")
    expect(() => placeHtmlDocument(doc, parsed)).not.toThrow()
    expect(doc.querySelector("#title")?.textContent).toBe("Kept")
    expect(doc.body.className).toBe("hero")
    expect(doc.documentElement.getAttribute("lang")).toBe("en")
    expect(doc.body.hasAttribute("=x")).toBe(false)
    expect(isHtmlShell(doc)).toBe(true)
    expect(htmlFrameOf(doc, laidOut(byRows).layout).pick({ x: 10, y: 5 })?.selector).toBe("#title")
  })

  test("the frame is out of the Tab order and takes no pointer: it has nothing to focus or scroll, and every press, wheel and finger over it belongs to the board beneath", () => {
    const view = render(<HtmlShape html={PAGE} title="landing" {...shapeHooks(laidOut(byRows).layout, [], [])} />)
    const frame = view.container.querySelector("iframe") as HTMLIFrameElement
    expect(frame.getAttribute("tabindex")).toBe("-1")
    expect(frame.className.split(" ")).toContain("pointer-events-none")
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

  test("a rendered page is handed the board palette as --tend-board-*, so a widget wears the board's own state colours", async () => {
    const palette = Object.fromEntries(BOARD_COLORS.map((color, index) => [color, `#00000${index}`]))
    const root = document.documentElement
    for (const [name, value] of Object.entries(palette)) root.style.setProperty(`--color-board-${name}`, value)
    try {
      const view = render(<HtmlShape html={PAGE} title="widget" {...shapeHooks(laidOut(byRows).layout, [], [])} />)
      const frame = view.container.querySelector("iframe") as HTMLIFrameElement
      await waitFor(() => expect(frame.contentDocument?.querySelector("#title")).not.toBeNull())
      const handed = frame.contentDocument!.documentElement.style
      for (const [name, value] of Object.entries(palette)) expect(handed.getPropertyValue(`--tend-board-${name}`)).toBe(value)
    } finally {
      for (const name of Object.keys(palette)) root.style.removeProperty(`--color-board-${name}`)
    }
  })

  test("an element is named by its id when it has one, by its path otherwise, with the words it showed — never a stylesheet's, and the root's own selector is whole", () => {
    const doc = parse(PAGE)
    const heading = doc.querySelector("h1")!
    expect(elementTarget(heading)).toEqual({ selector: "#title", text: "Good ideas need room." })
    const paragraph = doc.querySelector("p")!
    expect(elementTarget(paragraph).selector).toBe("html > body:nth-of-type(1) > p:nth-of-type(1)")
    expect(doc.querySelector(elementTarget(paragraph).selector)).toBe(paragraph)
    const root = elementTarget(doc.documentElement)
    expect(root.selector).toBe("html")
    expect(root.text).toBe("Good ideas need room. A shared place. Go")
    expect(elementTarget(doc.body)).toEqual({ selector: "html > body:nth-of-type(1)", text: "Good ideas need room. A shared place. Go" })
    const styled = parse('<h1>Hi<style>h1{color:red}</style></h1><template>never</template>')
    expect(elementTarget(styled.querySelector("h1")!).text).toBe("Hi")
    const frame = htmlFrameOf(doc, laidOut(byRows).layout)
    expect(frame.locate("#title")).toEqual({ x: 0, y: 0, w: 0, h: 0, text: "Good ideas need room." })
    expect(frame.locate("#gone")).toBeUndefined()
    expect(frame.locate("#(")).toBeUndefined()
  })
})

describe("its height", () => {
  test("is the page's own: the layout's measure of the filled page is handed on, capped, whenever it changes, a page not laid out (0 tall, as in a hidden tab) keeps the last height, and watching stops with the shape", async () => {
    const watched = laidOut(byRows)
    const heights: number[] = []
    const frames: (HtmlFrame | undefined)[] = []
    const view = render(<HtmlShape html={PAGE} title="landing" {...shapeHooks(watched.layout, heights, frames)} />)
    const frame = view.container.querySelector("iframe") as HTMLIFrameElement
    await waitFor(() => expect(frame.contentDocument?.querySelector("#title")?.textContent).toBe("Good ideas need room."))
    const doc = frame.contentDocument!
    const watching = watched.watching.at(-1)!
    expect(watching.doc).toBe(doc)
    expect(watched.stopped).toHaveLength(watched.watching.length - 1)
    watching.report(0)
    watching.report(312)
    watching.report(0)
    watching.report(HTML_PAGE_MAX_PX * 3)
    expect(heights).toEqual([312, HTML_PAGE_MAX_PX])
    expect(frames.at(-1)).toBeDefined()
    view.unmount()
    expect(watched.stopped).toHaveLength(watched.watching.length)
    expect(watched.stopped.every((stopped) => stopped === doc)).toBe(true)
    expect(frames.at(-1)).toBeUndefined()
  })
})

describe("under the Comment tool", () => {
  test("a point names the element under it with its box, and the page itself — or nothing — names none", () => {
    const doc = parse(PAGE)
    const frame = htmlFrameOf(doc, laidOut(byRows).layout)
    const box = { x: 0, y: 0, w: 0, h: 0 }
    expect(frame.pick({ x: 12, y: 6 })).toEqual({ selector: "#title", text: "Good ideas need room.", box })
    expect(frame.pick({ x: 30, y: 60 })).toEqual({ selector: "html > body:nth-of-type(1) > p:nth-of-type(1)", text: "A shared place.", box })
    expect(frame.pick({ x: 200, y: 380 })).toBeUndefined()
    expect(frame.pick({ x: 200, y: -5 })).toBeUndefined()
  })

  test("the element under a point is highlighted until the point leaves it, never the page itself, and the picked element wears its own ring instead", () => {
    const doc = parse(PAGE)
    const frame = htmlFrameOf(doc, laidOut(byRows).layout)
    markHtmlDocument(doc, { picking: true, picked: "#title" })
    const heading = doc.querySelector("h1")!
    const paragraph = doc.querySelector("p")!
    expect(heading.hasAttribute("data-tend-picked")).toBe(true)
    frame.hover({ x: 30, y: 60 })
    expect(paragraph.hasAttribute("data-tend-hover")).toBe(true)
    frame.hover({ x: 10, y: 5 })
    expect(paragraph.hasAttribute("data-tend-hover")).toBe(false)
    expect(heading.hasAttribute("data-tend-hover")).toBe(false)
    frame.hover({ x: 30, y: 60 })
    frame.hover({ x: 200, y: 380 })
    expect(doc.querySelector("[data-tend-hover]")).toBeNull()
    frame.hover({ x: 30, y: 60 })
    frame.hover(null)
    expect(doc.querySelector("[data-tend-hover]")).toBeNull()
    frame.hover({ x: 30, y: 60 })
    markHtmlDocument(doc, { picking: false })
    expect(doc.querySelector("[data-tend-hover],[data-tend-picked]")).toBeNull()
  })
})

describe("board links inside a page", () => {
  const LINKED = [
    '<h2 id="row" data-board-link="explainer" data-board-session="s-w1" data-board-shape="intro">Row seven</h2>',
    '<p id="queue" data-board-link="queue" data-board-station="prs">The queue</p>',
    '<p id="both" data-board-link="x" data-board-session="s-w1" data-board-station="prs">Both</p>',
    '<p id="neither" data-board-link="x">Neither</p>',
    '<p id="forged" data-tend-board-go="">Forged <span data-tend-board-glyph="">↗</span></p>',
  ].join("")
  const live = (to: { board: string }): BoardGoMark => ({ board: to.board, title: `${to.board} title`, standing: { kind: "live" } })
  const glyphOf = (doc: Document, id: string) => doc.querySelector(`#${id} > [data-tend-board-glyph]`)

  test("an element naming a board and exactly one holder wears the renderer's own mark and arrow; anything else, or an author's copy of the mark, wears none", () => {
    const doc = parse(LINKED)
    markBoardLinks(doc, live)
    expect(htmlFrameOf(doc, laidOut(() => null).layout).links()).toEqual([
      { session: "s-w1", board: "explainer", shape: "intro" },
      { station: "prs", board: "queue" },
    ])
    expect([...doc.querySelectorAll("[data-tend-board-go]")].map((node) => node.id)).toEqual(["row", "queue"])
    expect(glyphOf(doc, "row")?.querySelector("svg")).not.toBeNull()
    expect(glyphOf(doc, "row")?.getAttribute("title")).toBe("explainer title")
    expect(doc.querySelectorAll("[data-tend-board-glyph]").length).toBe(2)
    markBoardLinks(doc, live)
    expect(doc.querySelectorAll("[data-tend-board-glyph]").length).toBe(2)
  })

  test("a stale target's arrow is muted and says why", () => {
    const doc = parse(LINKED)
    markBoardLinks(doc, (to) => ({ board: to.board, title: to.board, standing: to.board === "queue" ? { kind: "stale", word: "Gone" } : { kind: "live" } }))
    expect(glyphOf(doc, "queue")?.getAttribute("data-tend-board-glyph")).toBe("stale")
    expect(glyphOf(doc, "queue")?.textContent).toBe("Gone")
    expect(glyphOf(doc, "row")?.getAttribute("data-tend-board-glyph")).toBe("")
  })

  test("only a point on the arrow names the link; the element's words name none, and a comment on the arrow names the element", () => {
    const doc = parse(LINKED)
    markBoardLinks(doc, live)
    const under = (doc: Document, point: HtmlPoint): Element | null => {
      if (point.y < 20) return point.x > 100 ? doc.querySelector("#row [data-tend-board-glyph] svg") : doc.querySelector("#row")
      return point.y < 40 ? doc.querySelector("#queue [data-tend-board-glyph]") : doc.body
    }
    const frame = htmlFrameOf(doc, laidOut(under).layout)
    expect(frame.linkAt({ x: 120, y: 10 })).toEqual({ session: "s-w1", board: "explainer", shape: "intro" })
    expect(frame.linkAt({ x: 20, y: 10 })).toBeUndefined()
    expect(frame.linkAt({ x: 20, y: 30 })).toEqual({ station: "prs", board: "queue" })
    expect(frame.linkAt({ x: 20, y: 90 })).toBeUndefined()
    expect(frame.pick({ x: 120, y: 10 })?.selector).toBe("#row")
    expect(frame.pick({ x: 120, y: 10 })?.text).toBe("Row seven")
  })
})
