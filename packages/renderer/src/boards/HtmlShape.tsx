/**
 * An HTML shape: an agent's scriptless document drawn inside a box on the
 * board, in a sandboxed iframe (same-origin, no scripts, no network, no
 * navigation).
 *
 * Under the ordinary tools the page is read like a page (D4): the wheel
 * scrolls it inside its box and its hover styles show, while every press,
 * drag and tap is FORWARDED to the sheet as if it had landed on the box —
 * so a click selects the shape and a drag moves it, from anywhere on it,
 * with a mouse, a finger or a pencil. A wheel the page cannot use (at its
 * end, or ⌘-wheel) is forwarded too, so the sheet keeps zooming and
 * panning under it. Links, buttons and forms do nothing.
 *
 * Under the Comment tool the page is picked instead: a still press — a
 * tap, a click, a pencil touch — picks the element under it and hands the
 * canvas a selector and the words it showed; a mouse or a hovering pencil
 * highlights the element under it first, a finger never (nothing hovers).
 *
 * Everything the document is told is in the sheet's own tokens, set as
 * CSS variables on its root: no white behind a page in the dark, no cursor
 * imposed while nobody is commenting. The listeners are installed by the
 * parent; authored code never runs.
 */

import { useEffect, useMemo, useRef } from "react"

export type HtmlElementTarget = { selector: string; text: string }

/** A pointer event inside the document, in the SHEET's client space. */
export type HtmlPointerFacts = {
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel"
  clientX: number
  clientY: number
  pointerId: number
  pointerType: string
  button: number
  buttons: number
  pressure: number
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
}

/** A wheel the page could not use, in the sheet's client space. */
export type HtmlWheelFacts = {
  deltaX: number
  deltaY: number
  clientX: number
  clientY: number
  ctrlKey: boolean
  metaKey: boolean
}

/** An element's box inside the document, in the document's own px — the
 *  shape's board units, from the shape's top-left corner. */
export type HtmlElementBox = { x: number; y: number; w: number; h: number }

/** What the canvas may ask of a loaded document. */
export type HtmlFrame = { locate: (selector: string) => HtmlElementBox | undefined }

export type HtmlHandlers = {
  /** The Comment tool is on: presses pick elements instead of reaching the sheet. */
  picking: boolean
  /** The element already picked, by selector — it wears the picked ring. */
  picked?: string
  /** Where the document's (0,0) is on the sheet, and how many sheet px one
   *  document px is (the camera's zoom). */
  origin: () => { left: number; top: number; scale: number }
  forward?: (facts: HtmlPointerFacts) => void
  forwardWheel?: (facts: HtmlWheelFacts) => void
  /** `at` is the document point pressed, in document px. */
  onPick?: (target: HtmlElementTarget, at: { x: number; y: number }) => void
  onScroll?: () => void
}

/** A press that travels less than this, in document px, is a tap. */
export const PICK_SLOP_PX = 6

/** The sheet's tokens the document is handed, as `--tend-<name>`. */
export type HtmlTokens = Readonly<Record<string, string>>

const DEFAULT_STYLE = [
  "html{background:var(--tend-surface);color:var(--tend-ink);color-scheme:var(--tend-scheme);touch-action:none;overscroll-behavior:none}",
  "body{margin:0}",
  "html[data-tend-picking] *{cursor:crosshair}",
  "[data-tend-hover]{outline:2px solid var(--tend-accent);outline-offset:1px}",
  "[data-tend-picked]{outline:2px solid var(--tend-accent);outline-offset:1px;background-color:var(--tend-accent-wash)}",
].join("")

/** Keep authored HTML in a scriptless document with no network or
 *  navigation. The parent installs the handlers; authored code never runs. */
export function htmlDocument(source: string): string {
  const doc = new window.DOMParser().parseFromString(source, "text/html")
  doc.querySelectorAll("script,iframe,frame,object,embed,base,meta,link").forEach((node) => node.remove())
  for (const node of doc.querySelectorAll("*")) {
    for (const attr of [...node.attributes]) {
      if (/^on/i.test(attr.name) || ["href", "action", "formaction", "target", "srcdoc", "autofocus"].includes(attr.name)) node.removeAttribute(attr.name)
    }
  }
  const policy = doc.createElement("meta")
  policy.httpEquiv = "Content-Security-Policy"
  policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"
  const defaults = doc.createElement("style")
  defaults.textContent = DEFAULT_STYLE
  doc.head.prepend(policy, defaults)
  return `<!doctype html>${doc.documentElement.outerHTML}`
}

export function elementTarget(element: Element): HtmlElementTarget {
  const parts: string[] = []
  let current: Element | null = element
  const text = (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 300)
  while (current && current.localName !== "html") {
    const parent: Element | null = current.parentElement
    if (/^[a-zA-Z][\w-]*$/.test(current.id) && current.ownerDocument.querySelectorAll(`#${current.id}`).length === 1) {
      parts.unshift(`#${current.id}`)
      return { selector: parts.join(" > "), text }
    }
    const siblings = parent ? [...parent.children].filter((node) => node.localName === current!.localName) : [current]
    parts.unshift(`${current.localName}:nth-of-type(${siblings.indexOf(current) + 1})`)
    current = parent
  }
  return { selector: `html > ${parts.join(" > ")}`, text }
}

/** Whether a wheel scrolls the document itself (there is room left in the
 *  wheel's dominant direction) or belongs to the sheet under it. */
export const wheelStaysInside = (
  scroll: { scrollTop: number; scrollHeight: number; clientHeight: number; scrollLeft: number; scrollWidth: number; clientWidth: number },
  delta: { deltaX: number; deltaY: number },
): boolean => {
  if (Math.abs(delta.deltaY) >= Math.abs(delta.deltaX)) {
    if (delta.deltaY > 0) return scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 0.5
    if (delta.deltaY < 0) return scroll.scrollTop > 0.5
    return false
  }
  if (delta.deltaX > 0) return scroll.scrollLeft + scroll.clientWidth < scroll.scrollWidth - 0.5
  if (delta.deltaX < 0) return scroll.scrollLeft > 0.5
  return false
}

/** The sheet's tokens set on the document's root. */
export const applyHtmlTokens = (doc: Document, tokens: HtmlTokens): void => {
  const root = doc.documentElement
  if (root === null) return
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(`--tend-${name}`, value)
}

const readTokens = (): HtmlTokens => {
  const root = document.documentElement
  const style = getComputedStyle(root)
  const token = (name: string) => style.getPropertyValue(`--color-${name}`).trim()
  return {
    surface: token("surface"),
    ink: token("ink"),
    accent: token("accent"),
    "accent-wash": token("accent-wash"),
    scheme: root.dataset.appearance === "dark" ? "dark" : "light",
  }
}

const find = (doc: Document, selector: string | undefined): Element | null => {
  if (selector === undefined) return null
  try {
    return doc.querySelector(selector)
  } catch {
    /* A stale or foreign selector finds nothing. */
    return null
  }
}

/** The picking marks on a document: the crosshair while picking, the
 *  picked element's ring. Applied again whenever either changes. */
export const markHtmlDocument = (doc: Document, marks: { picking: boolean; picked?: string }): void => {
  const root = doc.documentElement
  if (root === null) return
  if (marks.picking) root.setAttribute("data-tend-picking", "")
  else root.removeAttribute("data-tend-picking")
  for (const node of doc.querySelectorAll("[data-tend-picked]")) node.removeAttribute("data-tend-picked")
  if (!marks.picking) {
    for (const node of doc.querySelectorAll("[data-tend-hover]")) node.removeAttribute("data-tend-hover")
  }
  const picked = marks.picking ? find(doc, marks.picked) : null
  if (picked !== null) picked.setAttribute("data-tend-picked", "")
}

/** A loaded document's locator: an element's box by selector. */
export const htmlFrameOf = (doc: Document): HtmlFrame => ({
  locate: (selector) => {
    const element = find(doc, selector)
    if (element === null) return undefined
    const rect = element.getBoundingClientRect()
    return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
  },
})

const isElement = (target: EventTarget | null): target is Element =>
  target !== null && typeof target === "object" && (target as Node).nodeType === 1

/** Install the sheet's listeners on a document. The handlers are read at
 *  every event, so the caller keeps one installation across renders. */
export function installHtmlDocument(doc: Document, read: () => HtmlHandlers): () => void {
  let press: { x: number; y: number; target: Element } | null = null
  let hovered: Element | null = null
  const hover = (next: Element | null) => {
    if (hovered === next) return
    hovered?.removeAttribute("data-tend-hover")
    hovered = next
    hovered?.setAttribute("data-tend-hover", "")
  }
  const facts = (type: HtmlPointerFacts["type"], event: PointerEvent): HtmlPointerFacts => {
    const origin = read().origin()
    return {
      type,
      clientX: origin.left + event.clientX * origin.scale,
      clientY: origin.top + event.clientY * origin.scale,
      pointerId: event.pointerId,
      pointerType: event.pointerType === "" || event.pointerType === undefined ? "mouse" : event.pointerType,
      button: event.button,
      buttons: event.buttons,
      pressure: event.pressure,
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
    }
  }
  const down = (event: PointerEvent) => {
    /* No focus, no text selection, no compatibility mouse events: the
       press is the sheet's (or the picker's), never the page's. */
    event.preventDefault()
    const handlers = read()
    if (!handlers.picking) {
      handlers.forward?.(facts("pointerdown", event))
      return
    }
    hover(null)
    press = isElement(event.target) ? { x: event.clientX, y: event.clientY, target: event.target } : null
  }
  const move = (event: PointerEvent) => {
    const handlers = read()
    if (!handlers.picking) {
      handlers.forward?.(facts("pointermove", event))
      return
    }
    /* A finger never hovers; a mouse and a pencil in the air do. */
    if (event.pointerType === "touch" || event.buttons !== 0 || press !== null) return
    hover(isElement(event.target) && event.target !== find(doc, handlers.picked) ? event.target : null)
  }
  const up = (event: PointerEvent) => {
    const handlers = read()
    if (!handlers.picking) {
      handlers.forward?.(facts("pointerup", event))
      return
    }
    const pressed = press
    press = null
    if (pressed === null || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > PICK_SLOP_PX) return
    hover(null)
    handlers.onPick?.(elementTarget(pressed.target), { x: event.clientX, y: event.clientY })
  }
  const cancel = (event: PointerEvent) => {
    press = null
    const handlers = read()
    if (!handlers.picking) handlers.forward?.(facts("pointercancel", event))
  }
  const leave = () => hover(null)
  const swallow = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  const wheel = (event: WheelEvent) => {
    const handlers = read()
    const scroller = doc.scrollingElement ?? doc.documentElement
    const zoom = event.ctrlKey === true || event.metaKey === true
    if (!zoom && scroller !== null && wheelStaysInside(scroller, event)) return
    event.preventDefault()
    const origin = handlers.origin()
    /* A wheel is a mouse event in every browser; a test DOM's may carry
       no place, and then the shape's own corner stands in. */
    const at = { x: Number.isFinite(event.clientX) ? event.clientX : 0, y: Number.isFinite(event.clientY) ? event.clientY : 0 }
    handlers.forwardWheel?.({
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      clientX: origin.left + at.x * origin.scale,
      clientY: origin.top + at.y * origin.scale,
      ctrlKey: event.ctrlKey === true,
      metaKey: event.metaKey === true,
    })
  }
  const scrolled = () => read().onScroll?.()
  doc.addEventListener("pointerdown", down)
  doc.addEventListener("pointermove", move)
  doc.addEventListener("pointerup", up)
  doc.addEventListener("pointercancel", cancel)
  doc.addEventListener("pointerleave", leave)
  doc.addEventListener("click", swallow, true)
  doc.addEventListener("submit", swallow, true)
  doc.addEventListener("wheel", wheel, { passive: false })
  doc.addEventListener("scroll", scrolled, { passive: true })
  return () => {
    hover(null)
    doc.removeEventListener("pointerdown", down)
    doc.removeEventListener("pointermove", move)
    doc.removeEventListener("pointerup", up)
    doc.removeEventListener("pointercancel", cancel)
    doc.removeEventListener("pointerleave", leave)
    doc.removeEventListener("click", swallow, true)
    doc.removeEventListener("submit", swallow, true)
    doc.removeEventListener("wheel", wheel)
    doc.removeEventListener("scroll", scrolled)
  }
}

export function HtmlShape({ html, title, picking, picked, onPick, forward, forwardWheel, onScroll, onFrame }: {
  html: string
  title: string
  picking: boolean
  picked?: string
  onPick?: (target: HtmlElementTarget, at: { x: number; y: number }) => void
  forward?: (facts: HtmlPointerFacts) => void
  forwardWheel?: (facts: HtmlWheelFacts) => void
  onScroll?: () => void
  /** The loaded document's frame — undefined again when it goes. */
  onFrame?: (frame: HtmlFrame | undefined) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const source = useMemo(() => htmlDocument(html), [html])
  /* The latest handlers, read at event time: one installation serves
     every render. */
  const latest = useRef<Omit<HtmlHandlers, "origin">>({ picking })
  latest.current = {
    picking,
    ...(picked === undefined ? {} : { picked }),
    ...(onPick === undefined ? {} : { onPick }),
    ...(forward === undefined ? {} : { forward }),
    ...(forwardWheel === undefined ? {} : { forwardWheel }),
    ...(onScroll === undefined ? {} : { onScroll }),
  }
  const frameOf = useRef(onFrame)
  frameOf.current = onFrame
  const uninstall = useRef<(() => void) | undefined>(undefined)
  const install = () => {
    uninstall.current?.()
    uninstall.current = undefined
    const element = frame.current
    const doc = element?.contentDocument ?? null
    if (element === null || doc === null || doc.documentElement === null) return
    const origin = () => {
      const rect = element.getBoundingClientRect()
      const width = element.clientWidth || rect.width || 1
      return { left: rect.left, top: rect.top, scale: rect.width === 0 ? 1 : rect.width / width }
    }
    applyHtmlTokens(doc, readTokens())
    markHtmlDocument(doc, latest.current)
    const remove = installHtmlDocument(doc, () => ({ ...latest.current, origin }))
    frameOf.current?.(htmlFrameOf(doc))
    uninstall.current = () => {
      remove()
      frameOf.current?.(undefined)
    }
  }
  useEffect(() => {
    install()
    return () => {
      uninstall.current?.()
      uninstall.current = undefined
    }
    // The document is rebuilt for a new source; the handlers ride the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source])
  useEffect(() => {
    const doc = frame.current?.contentDocument ?? null
    if (doc !== null && doc.documentElement !== null) markHtmlDocument(doc, latest.current)
  }, [picking, picked])
  /* The appearance flips: the tokens inside follow it. */
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return
    const observer = new MutationObserver(() => {
      const doc = frame.current?.contentDocument ?? null
      if (doc !== null && doc.documentElement !== null) applyHtmlTokens(doc, readTokens())
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-appearance"] })
    return () => observer.disconnect()
  }, [])
  return <iframe ref={frame} title={`HTML ${title}`} sandbox="allow-same-origin" srcDoc={source} onLoad={install}
    className="h-full w-full border-0 bg-transparent" />
}
