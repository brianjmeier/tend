import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../test-support/render"
import { bridgedPages, type PageLayout } from "../../test-support/page-frames"
import { NO_PAGE_DIAGRAMS } from "../../test-support/page-diagrams"

import { BOARD_COLORS, type BoardLink } from "../../../boards/src/board-geometry"
import type { BoardGoMark } from "../../../kit/src/board"

import {
  PagePicture,
  HTML_PAGE_MAX_PX,
  pageShellOf,
  HtmlShape,
  PAGE_BROKEN_WORDS,
  PAGE_LEFT_WORDS,
  PLAIN_GOES,
  type HtmlFrame,
  type HtmlShapeHooks,
} from "./HtmlShape"
import type { PageFrames } from "./page-bridge"
import { PAGE_READY_MS } from "./page-document"
import { PAGE_WATCH_MAX } from "./page-bridge"
import { pinchWheelDeltaY } from "./board-wheel"

afterEach(cleanup)

const PAGE = '<style>h1{color:red}</style><h1 id="title">Good ideas need room.</h1><p>A shared place.</p><button>Go</button>'

const byRows: PageLayout = {
  height: 0,
  elementAt: (doc, point) => {
    if (point.y < 0) return null
    if (point.y < 40) return doc.querySelector("h1")
    if (point.y < 80) return doc.querySelector("p")
    if (point.y < 120) return doc.querySelector("button")
    return doc.body
  },
}

type Heard = { heights: number[]; frames: (HtmlFrame | undefined)[] }

const hooksOf = (frames: PageFrames, heard: Heard = { heights: [], frames: [] }, more: Partial<HtmlShapeHooks> = {}): HtmlShapeHooks => ({
  onEdit: () => Promise.resolve(false),
  onEditing: () => {},
  regions: [],
  regionView: { phone: false, screenScale: 1, wheelPage: 800 },
  drawings: [],
  goes: PLAIN_GOES,
  picking: false,
  live: true,
  frames,
  diagrams: NO_PAGE_DIAGRAMS,
  onHeight: (height) => heard.heights.push(height),
  onSubmit: () => {},
  passwords: false,
  onButton: () => {},
  onFrame: (frame) => heard.frames.push(frame),
  ...more,
})

const mount = async (html: string, layout: PageLayout = byRows, more: Partial<HtmlShapeHooks> = {}) => {
  const pages = bridgedPages(layout)
  const heard: Heard = { heights: [], frames: [] }
  const view = render(<HtmlShape html={html} title="landing" {...hooksOf(pages.frames, heard, more)} />)
  const frame = view.container.querySelector("iframe") as HTMLIFrameElement
  await waitFor(() => expect(pages.pages).toHaveLength(1))
  const page = pages.latest()
  await waitFor(() => expect(page.doc.body.childNodes.length).toBeGreaterThan(0))
  const rerender = (next: string, nextMore: Partial<HtmlShapeHooks> = more) => view.rerender(<HtmlShape html={next} title="landing" {...hooksOf(pages.frames, heard, nextMore)} />)
  return { view, frame, page, pages, heard, rerender }
}

const lastFrame = (heard: Heard): HtmlFrame => {
  const frame = heard.frames.at(-1)
  if (frame === undefined) throw new Error("The page published no frame.")
  return frame
}

describe("the frame", () => {
  test("is an opaque-origin frame whose only script is Tend's bridge, out of the Tab order, with the page's policy first in its head and no author markup in its source", async () => {
    const { frame, page } = await mount(PAGE)
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts")
    expect(frame.getAttribute("allow")).toBeNull()
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer")
    expect(frame.getAttribute("tabindex")).toBe("-1")
    expect(frame.getAttribute("srcdoc")).toBe(pageShellOf("nonce-1"))
    expect(pageShellOf("nonce-1")).not.toContain("Good ideas")
    const head = [...page.doc.head.children].map((node) => node.localName)
    expect(head.slice(0, 3)).toEqual(["meta", "script", "style"])
    expect(page.doc.querySelector("meta")?.getAttribute("content")).toContain("script-src 'sha256-")
  })

  test("takes the pointer only while the board says the page is live: under Select or Comment, read at a scale it can be read", async () => {
    const { frame, rerender } = await mount(PAGE)
    expect(frame.className.split(" ")).toContain("pointer-events-auto")
    rerender(PAGE, { live: false })
    expect(frame.className.split(" ")).toContain("pointer-events-none")
  })

  test("a frame the board moves loads again: its new document answers with the frame's own nonce, takes the bridge, and shows the same page", async () => {
    const { view, frame, pages } = await mount(PAGE)
    fireEvent.load(frame)
    await waitFor(() => expect(pages.pages).toHaveLength(2))
    await waitFor(() => expect(pages.latest().doc.querySelector("#title")?.textContent).toBe("Good ideas need room."))
    pages.tick(PAGE_READY_MS)
    expect(view.queryByRole("alert")).toBeNull()
    expect(view.container.querySelector("iframe")).toBe(frame)
  })

  test("a frame whose new document never answers with its nonce navigated away: the bridge is retired and the page says so until its next revision", async () => {
    const { view, frame, heard, rerender, pages } = await mount(PAGE)
    pages.strayNext()
    fireEvent.load(frame)
    pages.tick(PAGE_READY_MS - 1)
    expect(view.queryByRole("alert")).toBeNull()
    act(() => pages.tick(1))
    expect(view.getByRole("alert").textContent).toBe(PAGE_LEFT_WORDS)
    expect(view.container.querySelector("iframe")).toBeNull()
    expect(heard.frames.at(-1)).toBeUndefined()
    rerender('<h1 id="title">Next</h1>')
    expect(view.queryByRole("alert")).toBeNull()
    expect(view.container.querySelector("iframe")).not.toBeNull()
  })

  test("a page the bridge cannot place says so instead of keeping what it showed", async () => {
    const { view, page, heard } = await mount(PAGE)
    act(() => page.say({ kind: "broken", reason: "The selector list is not valid." }))
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe(`${PAGE_BROKEN_WORDS}: The selector list is not valid.`))
    expect(heard.frames.at(-1)).toBeUndefined()
  })
})

describe("the page the bridge places", () => {
  test("strips active content and keeps styles, and a later revision is a fresh document that takes over once it reports its height", async () => {
    const { view, page, pages, rerender } = await mount('<meta http-equiv="refresh" content="0;url=https://example.org"><script>alert(1)</script><style>h1{color:red}</style><h1 id="title" onclick="alert(1)">Title</h1><a href="https://example.org">Go</a><iframe src="about:blank"></iframe><svg><a xlink:href="https://example.org"><text>Go</text></a><set attributeName="href" to="https://example.org"/></svg><a ping="https://example.org/p" HREF="https://example.org">Ping</a><p data-tend-picked="">Forged</p>')
    const doc = page.doc
    expect(doc.querySelector("body script, body iframe, [onclick], [href], body meta, set, [ping], [data-tend-picked]")).toBeNull()
    expect(doc.querySelector("#title")?.textContent).toBe("Title")
    const styles = [...doc.querySelectorAll("style")].map((style) => style.textContent ?? "")
    expect(styles.some((css) => css.includes("h1{color:red}"))).toBe(true)
    const defaults = doc.querySelector("style[data-tend-own]")?.textContent ?? ""
    expect(defaults).toContain("background:var(--tend-surface)")
    expect(defaults).toContain("overflow:hidden")
    expect(defaults).not.toMatch(/#[0-9a-f]{3,6}|white(?!-space)|color-scheme:light/i)
    rerender('<body class="dark"><h1 id="title">Rewritten</h1></body>')
    await waitFor(() => expect(pages.pages).toHaveLength(2))
    const next = pages.latest()
    await waitFor(() => expect(next.doc.querySelector("#title")?.textContent).toBe("Rewritten"))
    expect(doc.querySelector("#title")?.textContent).toBe("Title")
    expect(view.getByTitle("HTML landing")).toBe(page.frame)
    act(() => next.report(180))
    await waitFor(() => expect(view.getByTitle("HTML landing")).toBe(next.frame))
    expect(page.frame.isConnected).toBe(false)
    expect(next.doc).not.toBe(doc)
    expect(next.doc.querySelectorAll("h1")).toHaveLength(1)
    expect(next.doc.body.className).toBe("dark")
    expect(next.doc.querySelectorAll("style[data-tend-own]")).toHaveLength(1)
    expect(next.doc.querySelectorAll("script[data-tend-own]")).toHaveLength(1)
  })

  test("is built from the sanitizer's own nodes, never from markup parsed twice: text a first parse holds inert stays text", async () => {
    const payload = '<form><math><mtext></form><form><mglyph><style></math><a href="https://evil.example/">x</a><img src="https://evil.example/px.png"></style></mglyph></mtext></math></form><h1 id="title">Kept</h1>'
    const { page, frame } = await mount(payload)
    await waitFor(() => expect(page.doc.querySelector("#title")?.textContent).toBe("Kept"))
    expect(page.doc.querySelector("[href],[action],a")).toBeNull()
    expect(frame.getAttribute("srcdoc")).not.toContain("evil.example")
  })

  test("a page whose named elements shadow the document's builtins is still placed, marked and picked", async () => {
    const shadowing = '<img name="addEventListener"><form name="querySelectorAll" id="f"><input name="localName"><input name="parentElement"><input name="id"><input name="attributes"></form><h1 id="title">Good ideas need room.</h1>'
    const layout: PageLayout = { height: 0, elementAt: (doc, at) => (at.y < 10 ? doc.getElementsByTagName("form")[0]! : doc.getElementsByTagName("h1")[0]!) }
    const { page, rerender, frame, heard } = await mount(shadowing, layout, { picking: true })
    rerender(shadowing, { picking: true, picked: "#title" })
    await waitFor(() => expect(page.doc.getElementsByTagName("h1")[0]!.hasAttribute("data-tend-picked")).toBe(true))
    const picks: (string | undefined)[] = []
    frame.addEventListener("pointerdown", () => picks.push(lastFrame(heard).pick({ x: 4, y: 4 })?.selector ?? lastFrame(heard).pick({ x: 10, y: 20 })?.selector))
    act(() => page.press({ x: 4, y: 4 }))
    await waitFor(() => expect(picks).toEqual(["#f"]))
    act(() => page.press({ x: 10, y: 20 }))
    await waitFor(() => expect(picks).toEqual(["#f", "#title"]))
  })

  test("an attribute name the parser keeps and the DOM refuses (`<body =x>`) is dropped, and the rest is placed", async () => {
    const { page } = await mount('<html lang="en"><body =x class="hero"><h1 id="title">Kept</h1></body></html>')
    expect(page.doc.querySelector("#title")?.textContent).toBe("Kept")
    expect(page.doc.body.className).toBe("hero")
    expect(page.doc.documentElement.getAttribute("lang")).toBe("en")
    expect(page.doc.body.hasAttribute("=x")).toBe(false)
  })

  test("wears Tend's tokens and the board palette as --tend-* variables on its root", async () => {
    const palette = Object.fromEntries(BOARD_COLORS.map((color, index) => [color, `#00000${index}`]))
    const root = document.documentElement
    for (const [name, value] of Object.entries(palette)) root.style.setProperty(`--color-board-${name}`, value)
    root.style.setProperty("--color-surface", "#29292d")
    const appearance = root.dataset.appearance
    root.dataset.appearance = "light"
    try {
      const { page } = await mount(PAGE)
      const handed = page.doc.documentElement.style
      expect(handed.getPropertyValue("--tend-surface")).toBe("#29292d")
      expect(handed.getPropertyValue("--tend-scheme")).toBe("light")
      for (const [name, value] of Object.entries(palette)) expect(handed.getPropertyValue(`--tend-board-${name}`)).toBe(value)
    } finally {
      for (const name of Object.keys(palette)) root.style.removeProperty(`--color-board-${name}`)
      root.style.removeProperty("--color-surface")
      if (appearance === undefined) delete root.dataset.appearance
      else root.dataset.appearance = appearance
    }
  })
})

describe("its height", () => {
  test("is the page's own: each measure is handed on, capped, and a page not laid out (0 tall) keeps the last height", async () => {
    const { page, heard } = await mount(PAGE)
    act(() => {
      page.report(0)
      page.report(312)
      page.report(0)
      page.report(HTML_PAGE_MAX_PX * 3)
    })
    await waitFor(() => expect(heard.heights).toEqual([312, HTML_PAGE_MAX_PX]))
  })
})

describe("the board's mirror of the page", () => {
  test("names an element's box and words once the page has measured it, and knows a selector the page does not hold", async () => {
    const { heard } = await mount(PAGE)
    await waitFor(() => expect(heard.frames.at(-1)).toBeDefined())
    expect(lastFrame(heard).locate("#title")).toBeUndefined()
    expect(lastFrame(heard).measures("#title")).toBe(false)
    lastFrame(heard).locate("#gone")
    lastFrame(heard).locate("#(")
    await waitFor(() => expect(lastFrame(heard).locate("#title")).toEqual({ x: 0, y: 0, w: 0, h: 0, text: "Good ideas need room." }))
    expect(lastFrame(heard).measures("#gone")).toBe(true)
    expect(lastFrame(heard).locate("#gone")).toBeUndefined()
    expect(lastFrame(heard).locate("#(")).toBeUndefined()
  })
})

describe("input over the page", () => {
  test("the wheel belongs to the board: a trusted wheel reaches the board at the same point, in board pixels; an untrusted one does nothing", async () => {
    const { frame, page } = await mount(PAGE)
    const wheels: { dy: number; x: number; y: number; zoom: boolean }[] = []
    frame.addEventListener("wheel", (event) => wheels.push({ dy: (event as WheelEvent).deltaY, x: (event as WheelEvent).clientX, y: (event as WheelEvent).clientY, zoom: (event as WheelEvent).ctrlKey }))
    act(() => page.wheel({ at: { x: 30, y: 40 }, dx: 0, dy: 120 }))
    act(() => page.wheel({ at: { x: 30, y: 40 }, dx: 0, dy: -60, ctrlKey: true }))
    await waitFor(() => expect(wheels).toEqual([{ dy: 120, x: 30, y: 40, zoom: false }, { dy: -60, x: 30, y: 40, zoom: true }]))
    act(() => page.forge(new (page.doc.defaultView as unknown as typeof window).WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 500 })))
    act(() => page.post({ kind: "wheel", dx: 0, dy: 500, mode: 0, zoom: false, x: 0, y: 0 }))
    act(() => page.wheel({ at: { x: 1, y: 1 }, dx: 0, dy: 7 }))
    await waitFor(() => expect(wheels.at(-1)?.dy).toBe(7))
    expect(wheels.map((wheel) => wheel.dy)).toEqual([120, -60, 7])
  })

  test("a still press is the board's, a drag selects text and is nobody's, and a press on a page control is the page's", async () => {
    const { frame, page } = await mount(PAGE)
    const presses: string[] = []
    frame.addEventListener("pointerdown", (event) => presses.push(`down ${(event as PointerEvent).clientX},${(event as PointerEvent).clientY}`))
    frame.addEventListener("pointerup", () => presses.push("up"))
    act(() => page.press({ x: 12, y: 6 }))
    await waitFor(() => expect(presses).toEqual(["down 12,6", "up"]))
    act(() => page.press({ x: 12, y: 6 }, { to: { x: 40, y: 60 } }))
    act(() => page.press({ x: 12, y: 100 }))
    act(() => page.press({ x: 13, y: 7 }))
    await waitFor(() => expect(presses).toEqual(["down 12,6", "up", "down 13,7", "up"]))
  })

  test("a trusted form submit hands the board the form's id with its checked radios and filled text fields only, never a password; an untrusted submit and a form never submitted say nothing", async () => {
    const submitted: { form: string; fields: readonly { name: string; value: string }[] }[] = []
    const { page } = await mount(
      '<form id="ask:1"><input type="radio" name="q0" value="Postgres"><input type="radio" name="q0" value="SQLite"><input type="text" name="q0-own"><input type="text" name="q1-own"><input type="password" name="secret" value="hunter2"></form><form id="other"><input type="text" name="note" value="kept"></form>',
      byRows,
      { onSubmit: (_html, form, fields) => submitted.push({ form, fields }) },
    )
    ;(page.doc.querySelector("input[value=SQLite]") as HTMLInputElement).checked = true
    ;(page.doc.querySelector("input[name=q0-own]") as HTMLInputElement).value = "in my words"
    const view = page.doc.defaultView as unknown as typeof window
    act(() => { page.doc.getElementById("ask:1")!.dispatchEvent(new view.Event("submit", { bubbles: true, cancelable: true })) })
    act(() => { page.submit("ask:1") })
    await waitFor(() => expect(submitted).toEqual([{ form: "ask:1", fields: [{ name: "q0", value: "SQLite" }, { name: "q0-own", value: "in my words" }] }]))
    act(() => { page.submit("other") })
    await waitFor(() => expect(submitted.at(-1)).toEqual({ form: "other", fields: [{ name: "note", value: "kept" }] }))
    expect(submitted).toHaveLength(2)
  })

  test("a page the board marked as the questions page sends its password field in a submit", async () => {
    const submitted: { name: string; value: string }[][] = []
    const { page } = await mount(
      '<form id="ask:1"><input type="password" name="q0-own" value="the-code"></form>',
      byRows,
      { passwords: true, onSubmit: (_html, _form, fields) => submitted.push([...fields]) },
    )
    act(() => { page.submit("ask:1") })
    await waitFor(() => expect(submitted).toEqual([[{ name: "q0-own", value: "the-code" }]]))
  })

  test("a trusted click on a button of type button hands the board its id, once; a submit button, a button without an id and an untrusted click say nothing", async () => {
    const heard: string[] = []
    const submitted: string[] = []
    const { page } = await mount(
      '<form id="ask:1"><button type="button" id="open-ask:1">Open</button><button type="button">Nameless</button><button type="submit" id="send">Send</button></form>',
      byRows,
      { onButton: (_html, element) => heard.push(element), onSubmit: (_html, form) => submitted.push(form) },
    )
    const view = page.doc.defaultView as unknown as typeof window
    act(() => { page.doc.getElementById("open-ask:1")!.dispatchEvent(new view.MouseEvent("click", { bubbles: true, cancelable: true })) })
    act(() => { page.click("button:not([id])") })
    act(() => { page.click("button[type=button][id]") })
    await waitFor(() => expect(heard).toEqual(["open-ask:1"]))
    act(() => { page.click("#send") })
    await waitFor(() => expect(submitted).toEqual(["ask:1"]))
    expect(heard).toEqual(["open-ask:1"])
  })

  test("a trusted click on a form's submit button and Enter in its text field each hand the board the form once, where no submit event fires", async () => {
    const submitted: string[] = []
    const { page } = await mount(
      '<form id="ask:1"><input type="radio" name="q0" value="A" checked><input type="text" name="q0-own"><button type="submit">Answer</button></form><button id="loose" type="submit">Loose</button>',
      byRows,
      { onSubmit: (_html, form, fields) => submitted.push(`${form}:${fields.map((field) => field.value).join("|")}`) },
    )
    act(() => { page.click("button[type=submit]") })
    ;(page.doc.querySelector("input[type=text]") as HTMLInputElement).value = "mine"
    act(() => { page.enter("input[type=text]", true) })
    act(() => { page.enter("input[type=text]") })
    act(() => { page.click("#loose") })
    await waitFor(() => expect(submitted).toEqual(["ask:1:A", "ask:1:A|mine"]))
  })

  test("under the Comment tool, a still press picks the element under it — the page itself names none — with its id or path and words, and the page's handler never sees it", async () => {
    const { frame, page, heard } = await mount(PAGE, byRows, { picking: true })
    const handled: string[] = []
    page.doc.querySelector("button")!.addEventListener("click", () => handled.push("click"))
    page.doc.querySelector("button")!.addEventListener("pointerdown", () => handled.push("pointerdown"))
    const picks: unknown[] = []
    frame.addEventListener("pointerdown", (event) => {
      const at = { x: (event as PointerEvent).clientX, y: (event as PointerEvent).clientY }
      picks.push(lastFrame(heard).pick(at) ?? null)
    })
    const box = { x: 0, y: 0, w: 0, h: 0 }
    act(() => page.press({ x: 12, y: 6 }))
    act(() => page.press({ x: 30, y: 60 }))
    act(() => page.press({ x: 30, y: 100 }))
    act(() => page.press({ x: 200, y: 380 }))
    await waitFor(() => expect(picks).toHaveLength(4))
    expect(picks).toEqual([
      { selector: "#title", text: "Good ideas need room.", box },
      { selector: "html > body:nth-of-type(1) > p:nth-of-type(1)", text: "A shared place.", box },
      { selector: "html > body:nth-of-type(1) > button:nth-of-type(1)", text: "Go", box },
      null,
    ])
    expect(handled).toEqual([])
    expect(lastFrame(heard).pick({ x: 12, y: 6 })).toBeUndefined()
  })

  test("under the Comment tool, a double click picks once", async () => {
    const { frame, page, heard } = await mount(PAGE, byRows, { picking: true })
    const picks: unknown[] = []
    frame.addEventListener("pointerdown", (event) => picks.push(lastFrame(heard).pick({ x: (event as PointerEvent).clientX, y: (event as PointerEvent).clientY })?.selector))
    act(() => {
      page.press({ x: 12, y: 6 })
      page.press({ x: 12, y: 6 }, { clicks: 2 })
    })
    await waitFor(() => expect(picks).toEqual(["#title"]))
    act(() => page.press({ x: 30, y: 60 }))
    await waitFor(() => expect(picks).toHaveLength(2))
  })

  test("under the Comment tool, the element under the pointer is outlined until the pointer leaves it, never the page itself, and the picked element wears its own ring", async () => {
    const { page, rerender } = await mount(PAGE, byRows, { picking: true, picked: "#title" })
    const heading = page.doc.querySelector("h1")!
    const paragraph = page.doc.querySelector("p")!
    await waitFor(() => expect(heading.hasAttribute("data-tend-picked")).toBe(true))
    page.hover({ x: 30, y: 60 })
    expect(paragraph.hasAttribute("data-tend-hover")).toBe(true)
    page.hover({ x: 10, y: 5 })
    expect(paragraph.hasAttribute("data-tend-hover")).toBe(false)
    expect(heading.hasAttribute("data-tend-hover")).toBe(false)
    page.hover({ x: 30, y: 60 })
    page.hover({ x: 200, y: 380 })
    expect(page.doc.querySelector("[data-tend-hover]")).toBeNull()
    page.hover({ x: 30, y: 60 })
    page.hover(null)
    expect(page.doc.querySelector("[data-tend-hover]")).toBeNull()
    page.hover({ x: 30, y: 60 })
    rerender(PAGE, { picking: false })
    await waitFor(() => expect(page.doc.querySelector("[data-tend-hover],[data-tend-picked]")).toBeNull())
  })

  test("keys go to the board, except copy and select-all, and every key while a page field is being typed in; Escape always goes, clears the page's selection and gives focus back", async () => {
    const { frame, page } = await mount(`${PAGE}<input id="field">`)
    const keys: string[] = []
    frame.addEventListener("keydown", (event) => keys.push((event as KeyboardEvent).metaKey ? `⌘${(event as KeyboardEvent).key}` : (event as KeyboardEvent).key))
    const selection = page.doc.defaultView!.getSelection()!
    const range = page.doc.createRange()
    range.selectNodeContents(page.doc.querySelector("h1")!)
    selection.addRange(range)
    act(() => {
      page.key("v")
      page.key("c", { metaKey: true })
      page.key("a", { metaKey: true })
      page.key("z", { metaKey: true })
    })
    await waitFor(() => expect(keys).toEqual(["v", "⌘z"]))
    ;(page.doc.querySelector("#field") as HTMLInputElement).focus()
    act(() => {
      page.key("v")
      page.key("Delete")
    })
    expect(selection.rangeCount).toBe(1)
    act(() => page.key("Escape"))
    await waitFor(() => expect(keys).toEqual(["v", "⌘z", "Escape"]))
    await waitFor(() => expect(selection.rangeCount).toBe(0))
  })

  test("a WebKit pinch over the page zooms the board at the point, as the ctrl-wheel the board already takes", async () => {
    const { frame, page } = await mount(PAGE)
    const wheels: { dy: number; zoom: boolean; x: number; y: number }[] = []
    frame.addEventListener("wheel", (event) => wheels.push({ dy: (event as WheelEvent).deltaY, zoom: (event as WheelEvent).ctrlKey, x: (event as WheelEvent).clientX, y: (event as WheelEvent).clientY }))
    act(() => {
      page.gesture("gesturestart", 1, { x: 30, y: 40 })
      page.gesture("gesturechange", 1.5, { x: 30, y: 40 })
      page.gesture("gesturechange", 3, { x: 30, y: 40 })
    })
    await waitFor(() => expect(wheels).toHaveLength(2))
    expect(wheels.map((wheel) => [wheel.zoom, wheel.x, wheel.y])).toEqual([[true, 30, 40], [true, 30, 40]])
    expect(wheels[0]!.dy).toBeCloseTo(pinchWheelDeltaY(1.5), 9)
    expect(wheels[1]!.dy).toBeCloseTo(pinchWheelDeltaY(2), 9)
  })

  test("the port is the board's alone: a handoff posted from inside the page, or a second one, is refused, and only the board's port hears the page", async () => {
    const { frame, page } = await mount(PAGE)
    const heardByOthers: unknown[] = []
    const inside = new MessageChannel()
    const second = new MessageChannel()
    inside.port1.onmessage = (event) => heardByOthers.push(event.data)
    second.port1.onmessage = (event) => heardByOthers.push(event.data)
    page.handOff("page", inside.port2)
    page.handOff("board", second.port2)
    const wheels: number[] = []
    frame.addEventListener("wheel", (event) => wheels.push((event as WheelEvent).deltaY))
    act(() => page.wheel({ at: { x: 1, y: 1 }, dx: 0, dy: 9 }))
    await waitFor(() => expect(wheels).toEqual([9]))
    expect(heardByOthers).toEqual([])
    inside.port1.close()
    second.port1.close()
  })

  test("the board's mirror keeps watching the selectors it last asked for: past its bound the oldest give way, so a new one still lands", async () => {
    const { heard } = await mount(PAGE)
    await waitFor(() => expect(heard.frames.at(-1)).toBeDefined())
    const mirror = lastFrame(heard)
    for (let index = 0; index < PAGE_WATCH_MAX + 40; index += 1) mirror.locate(`#gone-${index}`)
    mirror.locate("#title")
    await waitFor(() => expect(lastFrame(heard).measures("#title")).toBe(true))
    expect(lastFrame(heard).locate("#title")?.text).toBe("Good ideas need room.")
    expect(lastFrame(heard).measures("#gone-0")).toBe(false)
  })

  test("a press anywhere outside the page clears the page's text selection", async () => {
    const { page } = await mount(PAGE)
    const selection = page.doc.defaultView!.getSelection()!
    const range = page.doc.createRange()
    range.selectNodeContents(page.doc.querySelector("h1")!)
    selection.addRange(range)
    fireEvent.pointerDown(document.body)
    await waitFor(() => expect(selection.rangeCount).toBe(0))
  })
})

describe("board links inside a page", () => {
  const LINKED = [
    '<h2 id="row" data-board-link="explainer" data-board-session="s-w1" data-board-shape="intro">Row seven</h2>',
    '<p id="queue" data-board-link="queue" data-board-station="prs">The queue</p>',
    '<p id="both" data-board-link="x" data-board-session="s-w1" data-board-station="prs">Both</p>',
    '<p id="neither" data-board-link="x">Neither</p>',
    '<li id="worker" data-board-session="sess-1">Worker one</li>',
    '<li id="lonely" data-board-station="prs">A station alone</li>',
    '<p id="forged" data-tend-board-go="">Forged <span data-tend-board-glyph="">↗</span></p>',
  ].join("")
  const nameOf = (link: BoardLink) => (link.to === undefined ? link.session : link.to.board)
  const live = (link: BoardLink): BoardGoMark => ({ board: nameOf(link), title: `${nameOf(link)} title`, standing: { kind: "live" } })
  const glyphOf = (doc: Document, id: string) => doc.querySelector(`#${id} > [data-tend-board-glyph]`)
  const under: PageLayout = {
    height: 0,
    elementAt: (doc, point) => {
      if (point.y < 20) return point.x > 100 ? doc.querySelector("#row [data-tend-board-glyph] svg") : doc.querySelector("#row")
      return point.y < 40 ? doc.querySelector("#queue [data-tend-board-glyph]") : doc.body
    },
  }

  test("an element naming a board and exactly one holder, or a session alone, wears the renderer's mark and arrow; anything else, or an author's copy of the mark, wears none", async () => {
    const { page, heard } = await mount(LINKED, under, { goes: live })
    await waitFor(() => expect(page.doc.querySelectorAll("[data-tend-board-glyph]").length).toBe(3))
    expect(lastFrame(heard).links()).toEqual([
      { to: { session: "s-w1", board: "explainer", shape: "intro" } },
      { to: { station: "prs", board: "queue" } },
      { session: "sess-1" },
    ])
    expect([...page.doc.querySelectorAll("[data-tend-board-go]")].map((node) => node.id)).toEqual(["row", "queue", "worker"])
    expect(glyphOf(page.doc, "worker")?.getAttribute("title")).toBe("sess-1 title")
    expect(glyphOf(page.doc, "row")?.querySelector("svg")).not.toBeNull()
    expect(glyphOf(page.doc, "row")?.getAttribute("title")).toBe("explainer title")
  })

  test("a stale target's arrow is muted and says why, and follows the board's standing when it changes", async () => {
    const stale = (link: BoardLink): BoardGoMark => ({ board: nameOf(link), title: nameOf(link), standing: nameOf(link) === "queue" ? { kind: "stale", word: "Gone" } : { kind: "live" } })
    const { page, rerender } = await mount(LINKED, under, { goes: live })
    await waitFor(() => expect(glyphOf(page.doc, "queue")).not.toBeNull())
    rerender(LINKED, { goes: stale })
    await waitFor(() => expect(glyphOf(page.doc, "queue")?.getAttribute("data-tend-board-glyph")).toBe("stale"))
    expect(glyphOf(page.doc, "queue")?.textContent).toBe("Gone")
    expect(glyphOf(page.doc, "row")?.getAttribute("data-tend-board-glyph")).toBe("")
  })

  test("only a press on the arrow names the link; the element's words name none, and a comment on the arrow names the element", async () => {
    const { frame, page, heard, rerender } = await mount(LINKED, under, { goes: live })
    await waitFor(() => expect(glyphOf(page.doc, "row")).not.toBeNull())
    const seen: unknown[] = []
    frame.addEventListener("pointerup", (event) => {
      const at = { x: (event as PointerEvent).clientX, y: (event as PointerEvent).clientY }
      seen.push(lastFrame(heard).linkAt(at) ?? lastFrame(heard).pick(at)?.selector ?? null)
    })
    act(() => page.press({ x: 120, y: 10 }))
    act(() => page.press({ x: 20, y: 10 }))
    act(() => page.press({ x: 20, y: 30 }))
    await waitFor(() => expect(seen).toHaveLength(3))
    expect(seen).toEqual([{ to: { session: "s-w1", board: "explainer", shape: "intro" } }, null, { to: { station: "prs", board: "queue" } }])
    rerender(LINKED, { goes: live, picking: true })
    await waitFor(() => {
      page.hover({ x: 20, y: 10 })
      expect(page.doc.querySelector("#row")!.hasAttribute("data-tend-hover")).toBe(true)
    })
    act(() => page.press({ x: 120, y: 10 }))
    await waitFor(() => expect(seen).toHaveLength(4))
    expect(seen.at(-1)).toBe("#row")
  })
})

describe("a page's picture, what shows for it when many pages are shown small", () => {
  test("covers the live page only once it is drawn, and when the page is pictured again it waits for its new drawing rather than showing a blank", async () => {
    const frames = bridgedPages({ height: 0, elementAt: () => null }).frames
    const shown = (pictured: boolean) => <PagePicture html="<h1>Report</h1>" title="page-1" width={600} height={400} diagrams={NO_PAGE_DIAGRAMS} frames={frames} pictured={pictured}><p>live</p></PagePicture>
    const view = render(shown(true))
    const document = () => view.container.querySelector("[data-page-document]")!
    const source = () => view.container.querySelector<HTMLImageElement>("img[data-page-picture]")
    expect(document().classList.contains("invisible")).toBe(false)
    await waitFor(() => expect(source()).not.toBeNull())
    act(() => { fireEvent.load(source()!) })
    expect(document().classList.contains("invisible")).toBe(true)
    expect(view.getByRole("img", { name: "page-1" }).classList.contains("invisible")).toBe(false)
    view.rerender(shown(false))
    expect(source()).toBeNull()
    expect(document().classList.contains("invisible")).toBe(false)
    view.rerender(shown(true))
    expect(document().classList.contains("invisible")).toBe(false)
    await waitFor(() => expect(source()).not.toBeNull())
    act(() => { fireEvent.load(source()!) })
    expect(document().classList.contains("invisible")).toBe(true)
  })
})

test("a drawing pick reports the innermost id and its words without giving the parent access to the document", async () => {
  const { heard } = await mount('<section id="outer"><p id="row"><span>Row 3806</span></p></section>', {
    height: 300,
    elementAt: doc => doc.querySelector("span"),
  })
  const picked = await lastFrame(heard).anchorAt({ x: 10, y: 20 })
  expect(picked?.element).toBe("row")
  expect(picked?.text).toBe("Row 3806")
  expect(picked?.box).toEqual({ x: 0, y: 0, w: 0, h: 0 })
})

test("a drag on a drawing above a live page reaches the board through the private bridge", async () => {
  const { frame, page } = await mount('<p id="row">A finding</p>', byRows, { drawings: [{ kind: "box", x: 0, y: 0, w: 100, h: 100, filled: true }] })
  const heard: string[] = []
  for (const type of ["pointerdown", "pointermove", "pointerup"]) frame.addEventListener(type, () => heard.push(type))
  page.press({ x: 20, y: 20 }, { to: { x: 40, y: 30 } })
  await waitFor(() => expect(heard).toEqual(["pointerdown", "pointermove", "pointerup"]))
})

const regionLayout: PageLayout = {
  height: 800,
  elementAt: doc => doc.querySelector("figure"),
  bounds: element => {
    if (element.localName === "figure") return { x: 32, y: 180, w: 296, h: Number.parseFloat(element.firstElementChild?.getAttribute("style")?.match(/height:\s*([\d.]+)px/)?.[1] ?? "0") + 26 }
    return { x: 32, y: 180, w: 296, h: Number.parseFloat(element.getAttribute("style")?.match(/height:\s*([\d.]+)px/)?.[1] ?? "120") }
  },
}
const regionHooks = {
  regions: [{ element: "flow", bounds: { x: 24, y: 40, w: 400, h: 56 }, minimumLabel: 12 }],
  regionView: { phone: false, screenScale: 1, wheelPage: 800 },
}

test("a diagram region grows from drawing bounds and leaves its caption below the drawing", async () => {
  const { heard, page } = await mount('<figure class="tend-board" id="flow"><figcaption>One decision</figcaption></figure>', regionLayout, regionHooks)
  const frame = lastFrame(heard)
  frame.locate("#flow")
  await waitFor(() => expect(frame.locate("#flow")).toMatchObject({ region: { origin: { x: 32, y: 180 }, scale: 1, clip: { x: 32, y: 180, w: 296, h: 120 } } }))
  expect(page.doc.querySelector("figure")?.lastElementChild?.localName).toBe("figcaption")
})

test("horizontal region scroll reaches its edge then returns the remaining board pan", async () => {
  const { heard } = await mount('<figure class="tend-board" id="flow"><figcaption>Flow</figcaption></figure>', regionLayout, regionHooks)
  const frame = lastFrame(heard)
  frame.locate("#flow")
  await waitFor(() => expect(frame.locate("#flow")).toHaveProperty("region"))
  expect(await frame.scrollRegion({ x: 50, y: 220 }, 200)).toBe(48)
  expect(frame.locate("#flow")).toMatchObject({ region: { origin: { x: -120, y: 180 }, scale: 1 } })
  expect(await frame.scrollRegion({ x: 50, y: 220 }, -200)).toBe(-48)
})

test("a phone region stops shrinking at a 10.5 px label, then scrolls", async () => {
  const { heard } = await mount('<figure class="tend-board" id="flow"><figcaption>Flow</figcaption></figure>', regionLayout, { ...regionHooks, regionView: { phone: true, screenScale: 1, wheelPage: 800 } })
  const frame = lastFrame(heard)
  frame.locate("#flow")
  await waitFor(() => expect(frame.locate("#flow")).toMatchObject({ region: { scale: .875, clip: { w: 296, h: 105 } } }))
  expect(await frame.scrollRegion({ x: 50, y: 220 }, 200)).toBe(104)
})
test("the phone floor limits only the region's own shrink, so zooming the board out still shrinks its labels", async () => {
  const { heard } = await mount('<figure class="tend-board" id="flow"><figcaption>Flow</figcaption></figure>', regionLayout, { ...regionHooks, regionView: { phone: true, screenScale: .5, wheelPage: 800 } })
  const frame = lastFrame(heard)
  frame.locate("#flow")
  await waitFor(() => expect(frame.locate("#flow")).toMatchObject({ region: { scale: .875, clip: { h: 105 } } }))
})

test("the inside of an outline mark leaves the doc's native text drag alone", async () => {
  const { frame, page, heard: frames } = await mount('<p id="row">A finding</p>', byRows, { drawings: [{ kind: "box", x: 0, y: 0, w: 100, h: 100, filled: false }] })
  const heard: string[] = []
  for (const type of ["pointerdown", "pointermove", "pointerup"]) frame.addEventListener(type, () => heard.push(type))
  page.press({ x: 20, y: 20 }, { to: { x: 40, y: 30 } })
  await lastFrame(frames).anchorAt({ x: 20, y: 20 })
  expect(heard).toEqual([])
})

test("a hidden page cannot overwrite measured anchor positions; showing it publishes its boxes", async () => {
  const pages = bridgedPages({ ...byRows, height: 200 })
  let visible = false
  const heard: Heard = { heights: [], frames: [] }
  render(<HtmlShape html={PAGE} title="hidden" {...hooksOf({ ...pages.frames, visible: () => visible }, heard)} />)
  await waitFor(() => expect(pages.pages).toHaveLength(1))
  await waitFor(() => expect(pages.latest().doc.querySelector("h1")?.textContent).toBe("Good ideas need room."))
  const frame = lastFrame(heard)
  frame.locate("#title")
  await frame.anchorAt({ x: 10, y: 20 })
  await frame.anchorAt({ x: 10, y: 20 })
  expect(frame.measures("#title")).toBe(false)
  expect(heard.heights).toEqual([])
  visible = true
  pages.latest().report(300)
  await waitFor(() => expect(frame.measures("#title")).toBe(true))
  expect(heard.heights).toEqual([300])
})

test("double-clicking a leaf label edits in place and sends its before and after through the bridge", async () => {
  const edits: { element: string; before: string; after: string; source: string }[] = []
  const { page } = await mount('<h1 id="title">Before</h1>', byRows, { onEdit: async (edit, source) => { edits.push({ ...edit, source }); return true } })
  page.press({ x: 10, y: 20 }, { clicks: 2 })
  await waitFor(() => expect(page.doc.querySelector("textarea[data-tend-edit]")).not.toBeNull())
  const editor = page.doc.querySelector<HTMLTextAreaElement>("textarea[data-tend-edit]")!
  editor.value = "After & true"
  page.key("Enter")
  await waitFor(() => expect(edits).toEqual([{ element: "title", before: "Before", after: "After & true", source: '<h1 id="title">Before</h1>' }]))
  expect(page.doc.querySelector("#title")?.textContent).toBe("After & true")
})

test("a double click that lands on a drawing does not start a label edit", async () => {
  const edits: unknown[] = []
  const { page } = await mount('<h1 id="title">Before</h1>', byRows, { onEdit: async (edit) => { edits.push(edit); return true }, drawings: [{ kind: "box", x: 0, y: 0, w: 100, h: 100, filled: true }] })
  page.press({ x: 10, y: 20 }, { clicks: 2 })
  expect(page.doc.querySelector("textarea[data-tend-edit]")).toBeNull()
  expect(edits).toEqual([])
})
test("Escape cancels a label edit, and a refused edit restores the old words", async () => {
  const { page, heard } = await mount('<h1 id="title">Before</h1>', byRows, { onEdit: async () => false })
  await lastFrame(heard).editAt({ x: 10, y: 20 })
  await waitFor(() => expect(page.doc.querySelector("textarea[data-tend-edit]")).not.toBeNull())
  page.doc.querySelector<HTMLTextAreaElement>("textarea[data-tend-edit]")!.value = "Cancelled"
  page.key("Escape")
  expect(page.doc.querySelector("#title")?.textContent).toBe("Before")
  await lastFrame(heard).editAt({ x: 10, y: 20 })
  await waitFor(() => expect(page.doc.querySelector("textarea[data-tend-edit]")).not.toBeNull())
  page.doc.querySelector<HTMLTextAreaElement>("textarea[data-tend-edit]")!.value = "Refused"
  page.key("Enter")
  await waitFor(() => expect(page.doc.querySelector("#title")?.textContent).toBe("Before"))
})
