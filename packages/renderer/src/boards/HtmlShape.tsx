/**
 * An HTML shape: an agent's scriptless document drawn inside a box on the
 * board, in a sandboxed iframe (same-origin, no scripts, no network, no
 * navigation).
 *
 * Under the ordinary tools the page is read like a page (D4): the wheel
 * scrolls it inside its box and its hover styles show, while every press,
 * drag and tap is FORWARDED to the sheet as if it had landed on the box —
 * so a click selects the shape and a drag moves it, from anywhere on it,
 * with a mouse, a finger or a pencil. Two fingers on the page are the
 * trackpad's two fingers: they scroll it, and past its end they pan the
 * sheet; spread or pinched, they zoom the sheet. A wheel the page cannot
 * use (at its end, or ⌘-wheel) is forwarded too, so the sheet keeps
 * zooming and panning under it. Links, buttons and forms do nothing.
 *
 * Under the Comment tool the page is picked instead: a still press — a
 * tap, a click, a pencil touch — picks the element under it and hands the
 * canvas a selector, the words it showed and its box at that moment; a
 * mouse or a hovering pencil highlights the element under it first, a
 * finger never (nothing hovers).
 *
 * Everything the document is told is in the sheet's own tokens, set as
 * CSS variables on its root: no white behind a page in the dark, no cursor
 * imposed while nobody is commenting. The listeners are installed by the
 * parent; authored code never runs.
 */

import { useEffect, useMemo, useRef } from "react"

/** An element's box inside the document, in the document's own px — the
 *  shape's board units, from the shape's top-left corner. */
export type HtmlElementBox = { x: number; y: number; w: number; h: number }

/** An element as picked: the selector that finds it, the words it showed,
 *  and its box at the press (absent from a bare `elementTarget`). */
export type HtmlElementTarget = { selector: string; text: string; box?: HtmlElementBox }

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

/** What the canvas may ask of a loaded document: an element's box by
 *  selector, with the words it shows now — so a stale selector that finds
 *  a stranger is told apart from the element the comment was made on. */
export type HtmlFrame = { locate: (selector: string) => (HtmlElementBox & { text: string }) | undefined }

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
/** Two fingers whose distance changes by more than this, in document px,
 *  are a pinch (the sheet's zoom); moving together, they scroll the page. */
export const PINCH_SLOP_PX = 16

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
/** The attributes that could take the page somewhere or run something:
 *  every `on*` handler, every navigation target, whatever its namespace
 *  prefix (`xlink:href` is `href` too). */
const NAVIGATING_ATTRIBUTES = new Set(["href", "action", "formaction", "target", "srcdoc", "autofocus", "ping", "shadowrootmode"])
const isNavigatingAttribute = (attr: Attr): boolean => {
  const local = (attr.localName ?? attr.name).toLowerCase()
  const whole = attr.name.toLowerCase()
  return /^on/i.test(local) || NAVIGATING_ATTRIBUTES.has(local) || NAVIGATING_ATTRIBUTES.has(whole.slice(whole.indexOf(":") + 1))
}

/** What is cut out whole: scripts, nested documents, resource hints, and
 *  `<template>` (a declarative shadow root the parser attaches live, whose
 *  content no selector visits) and SVG's timed setters (`<set to>` puts an
 *  attribute back after the sanitizer has gone). */
const REMOVED_ELEMENTS = "script,iframe,frame,object,embed,base,meta,link,template,set,animate,animateMotion,animateTransform,animatemotion,animatetransform"

export function htmlDocument(source: string): string {
  const doc = new window.DOMParser().parseFromString(source, "text/html")
  doc.querySelectorAll(REMOVED_ELEMENTS).forEach((node) => node.remove())
  for (const node of doc.querySelectorAll("*")) {
    for (const attr of [...node.attributes]) {
      if (isNavigatingAttribute(attr)) node.removeAttributeNode(attr)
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

/** The words an element shows, as a comment quotes them. */
const wordsOf = (element: Element): string => (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 300)

const boxOf = (element: Element): HtmlElementBox => {
  const rect = element.getBoundingClientRect()
  return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
}

export function elementTarget(element: Element): HtmlElementTarget {
  const parts: string[] = []
  let current: Element | null = element
  const text = wordsOf(element)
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

/** A loaded document's locator: an element's box and words by selector. */
export const htmlFrameOf = (doc: Document): HtmlFrame => ({
  locate: (selector) => {
    const element = find(doc, selector)
    if (element === null) return undefined
    return { ...boxOf(element), text: wordsOf(element) }
  },
})

/** Two fingers moving together scroll the document as far as it has room
 *  in the direction they move; what it could not take (all of it at its
 *  end, the rest past it) is handed back for the sheet to pan by. */
export const scrollDocumentBy = (
  scroller: { scrollTop: number; scrollHeight: number; clientHeight: number; scrollLeft: number; scrollWidth: number; clientWidth: number },
  delta: { deltaX: number; deltaY: number },
): { deltaX: number; deltaY: number } => {
  if (!wheelStaysInside(scroller, delta)) return delta
  const before = { left: scroller.scrollLeft, top: scroller.scrollTop }
  scroller.scrollLeft += delta.deltaX
  scroller.scrollTop += delta.deltaY
  return { deltaX: delta.deltaX - (scroller.scrollLeft - before.left), deltaY: delta.deltaY - (scroller.scrollTop - before.top) }
}

const SWALLOWED = ["click", "auxclick", "submit", "contextmenu", "dragstart"] as const

const isElement = (target: EventTarget | null): target is Element =>
  target !== null && typeof target === "object" && (target as Node).nodeType === 1

/** Install the sheet's listeners on a document. The handlers are read at
 *  every event, so the caller keeps one installation across renders. */
export function installHtmlDocument(doc: Document, read: () => HtmlHandlers): () => void {
  let press: { x: number; y: number; target: Element } | null = null
  let hovered: Element | null = null
  /* The fingers down on the page, and the two of them once they are a
     gesture of their own: undecided until one travels — a change of
     distance is the sheet's pinch, a move together scrolls the page. A
     finger left over when the other lifts is spent: nothing of it reaches
     the sheet until it lifts too. */
  const fingers = new Map<number, { x: number; y: number }>()
  const spent = new Set<number>()
  let pair: { a: number; b: number; d0: number; mid0: { x: number; y: number }; mid: { x: number; y: number }; d: number; mode?: "zoom" | "scroll" } | null = null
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
  const pointOf = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY })
  const midOf = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(b.x - a.x, b.y - a.y)
  /** A second finger: the first's press is taken back from the sheet (its
   *  drag was never a move) and the two are the page's until one lifts. */
  const secondFinger = (event: PointerEvent, handlers: HtmlHandlers): boolean => {
    if (event.pointerType !== "touch") return false
    if (spent.has(event.pointerId)) return true
    fingers.set(event.pointerId, pointOf(event))
    if (fingers.size === 1) return false
    if (fingers.size > 2 || pair !== null) return true
    const [first, second] = [...fingers.entries()] as [[number, { x: number; y: number }], [number, { x: number; y: number }]]
    const origin = handlers.origin()
    handlers.forward?.({ ...facts("pointercancel", event), pointerId: first[0], clientX: origin.left + first[1].x * origin.scale, clientY: origin.top + first[1].y * origin.scale })
    const mid = midOf(first[1], second[1])
    pair = { a: first[0], b: second[0], d0: distance(first[1], second[1]), mid0: mid, mid, d: distance(first[1], second[1]) }
    return true
  }
  const fingerMoves = (event: PointerEvent, handlers: HtmlHandlers): boolean => {
    if (event.pointerType !== "touch") return false
    if (spent.has(event.pointerId)) return true
    if (!fingers.has(event.pointerId)) return false
    fingers.set(event.pointerId, pointOf(event))
    if (pair === null || (event.pointerId !== pair.a && event.pointerId !== pair.b)) return pair !== null
    const a = fingers.get(pair.a)
    const b = fingers.get(pair.b)
    if (a === undefined || b === undefined) return true
    const mid = midOf(a, b)
    const d = distance(a, b)
    if (pair.mode === undefined) {
      if (Math.abs(d - pair.d0) > PINCH_SLOP_PX) {
        /* The sheet's pinch, from here: both fingers land on the sheet now. */
        pair.mode = "zoom"
        const origin = handlers.origin()
        for (const [id, finger] of [[pair.a, a], [pair.b, b]] as const) {
          handlers.forward?.({ ...facts("pointerdown", event), pointerId: id, clientX: origin.left + finger.x * origin.scale, clientY: origin.top + finger.y * origin.scale, buttons: 1 })
        }
      } else if (distance(mid, pair.mid0) > PICK_SLOP_PX) pair.mode = "scroll"
    }
    if (pair.mode === "zoom") {
      handlers.forward?.(facts("pointermove", event))
    } else if (pair.mode === "scroll") {
      const delta = { deltaX: pair.mid.x - mid.x, deltaY: pair.mid.y - mid.y }
      const scroller = doc.scrollingElement ?? doc.documentElement
      const left = scroller === null ? delta : scrollDocumentBy(scroller, delta)
      if (Math.abs(left.deltaX) > 0.5 || Math.abs(left.deltaY) > 0.5) {
        const origin = handlers.origin()
        handlers.forwardWheel?.({ ...left, clientX: origin.left + mid.x * origin.scale, clientY: origin.top + mid.y * origin.scale, ctrlKey: false, metaKey: false })
      }
    }
    pair.mid = mid
    pair.d = d
    return true
  }
  const fingerLifts = (event: PointerEvent, handlers: HtmlHandlers): boolean => {
    if (event.pointerType !== "touch") return false
    const wasSpent = spent.delete(event.pointerId)
    if (!fingers.delete(event.pointerId) || wasSpent) return wasSpent
    if (pair === null) return false
    if (event.pointerId !== pair.a && event.pointerId !== pair.b) return true
    if (pair.mode === "zoom") {
      /* The sheet's pinch ends with both fingers: the one lifting, and
         the one still down — spent here, it lifts on the sheet now. */
      const type = event.type === "pointercancel" ? "pointercancel" : "pointerup"
      const origin = handlers.origin()
      handlers.forward?.(facts(type, event))
      for (const [id, finger] of fingers) {
        handlers.forward?.({ ...facts(type, event), pointerId: id, clientX: origin.left + finger.x * origin.scale, clientY: origin.top + finger.y * origin.scale, buttons: 0 })
      }
    }
    pair = null
    for (const id of fingers.keys()) spent.add(id)
    return true
  }
  const down = (event: PointerEvent) => {
    /* No focus, no text selection, no compatibility mouse events: the
       press is the sheet's (or the picker's), never the page's. */
    event.preventDefault()
    const handlers = read()
    if (!handlers.picking) {
      if (!secondFinger(event, handlers)) handlers.forward?.(facts("pointerdown", event))
      return
    }
    hover(null)
    press = isElement(event.target) ? { x: event.clientX, y: event.clientY, target: event.target } : null
  }
  const move = (event: PointerEvent) => {
    const handlers = read()
    if (!handlers.picking) {
      if (!fingerMoves(event, handlers)) handlers.forward?.(facts("pointermove", event))
      return
    }
    /* A finger never hovers; a mouse and a pencil in the air do. */
    if (event.pointerType === "touch" || event.buttons !== 0 || press !== null) return
    hover(isElement(event.target) && event.target !== find(doc, handlers.picked) ? event.target : null)
  }
  const up = (event: PointerEvent) => {
    const handlers = read()
    if (!handlers.picking) {
      if (!fingerLifts(event, handlers)) handlers.forward?.(facts("pointerup", event))
      return
    }
    const pressed = press
    press = null
    if (pressed === null || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > PICK_SLOP_PX) return
    hover(null)
    handlers.onPick?.({ ...elementTarget(pressed.target), box: boxOf(pressed.target) }, { x: event.clientX, y: event.clientY })
  }
  const cancel = (event: PointerEvent) => {
    press = null
    const handlers = read()
    if (!handlers.picking && !fingerLifts(event, handlers)) handlers.forward?.(facts("pointercancel", event))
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
  /* A click, a middle click, a long press's menu, a drag out: none of
     them takes the page anywhere. */
  for (const type of SWALLOWED) doc.addEventListener(type, swallow, true)
  doc.addEventListener("wheel", wheel, { passive: false })
  doc.addEventListener("scroll", scrolled, { passive: true })
  return () => {
    hover(null)
    doc.removeEventListener("pointerdown", down)
    doc.removeEventListener("pointermove", move)
    doc.removeEventListener("pointerup", up)
    doc.removeEventListener("pointercancel", cancel)
    doc.removeEventListener("pointerleave", leave)
    for (const type of SWALLOWED) doc.removeEventListener(type, swallow, true)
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
