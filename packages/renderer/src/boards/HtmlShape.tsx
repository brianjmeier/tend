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
 *
 * The frame's document is Tend's own shell (the policy and the defaults,
 * loaded before any authored node exists); the authored markup is parsed
 * once, stripped, and its nodes IMPORTED into the shell as they are —
 * never serialized and parsed again, since a second parse can turn text
 * the first held inert (a `<style>` inside MathML) into live elements.
 * And every builtin of the document and its nodes is read through the
 * prototype: authored markup can plant own properties on a document
 * (`<img name="addEventListener">` — a document exposes its named
 * elements over its own methods) and on a form (its controls by name),
 * and nothing here trips on one.
 */

import { useEffect, useRef } from "react"

import type { BoardCommentBox, BoardCommentElement } from "../../../boards/src/board-comments"

/** An element's box inside the document, in the document's own px — the
 *  shape's board units, from the shape's top-left corner. */
export type HtmlElementBox = BoardCommentBox

/** An element as picked: the selector that finds it, the words it showed,
 *  and its box at the press (absent from a bare `elementTarget`). */
export type HtmlElementTarget = BoardCommentElement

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
export type HtmlFrame = {
  locate: (selector: string) => (HtmlElementBox & { text: string }) | undefined
  /** Scroll the document so the element stands in its box, when it does not. */
  reveal: (selector: string) => void
}

/** The room a revealed element keeps above it, in the document's px. */
const REVEAL_MARGIN_PX = 16

/** An element's box on the sheet, kept inside its page's box — nothing
 *  when the page is not loaded or holds no such element. */
export const elementBoxIn = (shapeBox: HtmlElementBox, frame: HtmlFrame | undefined, selector: string): HtmlElementBox | undefined => {
  const found = frame?.locate(selector)
  if (found === undefined) return undefined
  const inside = (value: number, size: number) => Math.min(Math.max(value, 0), size)
  const left = inside(found.x, shapeBox.w)
  const top = inside(found.y, shapeBox.h)
  return {
    x: shapeBox.x + left,
    y: shapeBox.y + top,
    w: inside(found.x + found.w, shapeBox.w) - left,
    h: inside(found.y + found.h, shapeBox.h) - top,
  }
}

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
  /** `at` is the document point pressed, in document px; the target is
   *  absent for a press on the page itself (its root or body: the room
   *  below short content), a comment on the shape and not an element. */
  onPick?: (target: HtmlElementTarget | undefined, at: { x: number; y: number }) => void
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

/* ——— builtins through the prototype ——— */

/** A builtin of a document or a node, read through its prototype chain and
 *  never as an own property: a document's named elements (`<img name>`,
 *  `<form name>`) and a form's named controls stand as own properties over
 *  the builtins of the same name, and no script runs that could touch a
 *  prototype. Absent up the chain, undefined. */
const builtin = <T,>(object: object, name: string): T => {
  let proto: object | null = Object.getPrototypeOf(object)
  while (proto !== null) {
    const held = Object.getOwnPropertyDescriptor(proto, name)
    if (held !== undefined) return (held.get !== undefined ? held.get.call(object) : held.value) as T
    proto = Object.getPrototypeOf(proto)
  }
  return undefined as T
}
const invoke = <T,>(object: object, name: string, ...args: unknown[]): T => {
  const method = builtin<((...held: unknown[]) => T) | undefined>(object, name)
  if (typeof method !== "function") throw new TypeError(`${name} is not a builtin here`)
  return method.apply(object, args)
}
const rootOf = (doc: Document): HTMLElement | null => builtin<HTMLElement | null>(doc, "documentElement") ?? null
const scrollerOf = (doc: Document): Element | null => builtin<Element | null>(doc, "scrollingElement") ?? rootOf(doc)
const localNameOf = (node: Node): string => builtin<string>(node, "localName") ?? ""
const nodeTypeOf = (node: Node): number => builtin<number>(node, "nodeType") ?? 0
const childrenOf = (node: Node): Element[] => [...(builtin<HTMLCollection | undefined>(node, "children") ?? [])]
const childNodesOf = (node: Node): Node[] => [...(builtin<NodeList | undefined>(node, "childNodes") ?? [])]
const parentOf = (node: Node): Element | null => builtin<Element | null>(node, "parentElement") ?? null
const attributesOf = (node: Element): Attr[] => [...(builtin<NamedNodeMap | undefined>(node, "attributes") ?? [])]
const queryAll = (scope: Document | Element, selector: string): Element[] => [...invoke<NodeListOf<Element>>(scope, "querySelectorAll", selector)]
const setAttribute = (node: Element, name: string, value: string): void => invoke(node, "setAttribute", name, value)
const removeAttribute = (node: Element, name: string): void => invoke(node, "removeAttribute", name)
const hasAttribute = (node: Element, name: string): boolean => invoke<boolean>(node, "hasAttribute", name)
const listen = (doc: Document, type: string, handler: (event: never) => void, options?: boolean | AddEventListenerOptions): void =>
  invoke(doc, "addEventListener", type, handler, options)
const unlisten = (doc: Document, type: string, handler: (event: never) => void, options?: boolean): void =>
  invoke(doc, "removeEventListener", type, handler, options)

/* ——— the document ——— */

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

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"

/** The frame's own document: the policy in its head at parse time (so it
 *  holds), the defaults, an empty body — and nothing authored, ever, in
 *  its markup. `data-tend-shell` tells it from the frame's first blank
 *  page; `data-tend-own` keeps the two of ours through every refill. */
export const HTML_SHELL = `<!doctype html><html data-tend-shell=""><head><meta data-tend-own="" http-equiv="Content-Security-Policy" content="${POLICY}"><style data-tend-own="">${DEFAULT_STYLE}</style></head><body></body></html>`

/** Whether a frame's document is the shell, loaded and ready to fill. */
export const isHtmlShell = (doc: Document | null): doc is Document => {
  const root = doc === null ? null : rootOf(doc)
  return root !== null && hasAttribute(root, "data-tend-shell")
}

/** Authored HTML parsed once, inert, and stripped of everything that runs,
 *  loads or navigates. The parse is a DOMParser's: its scripts never run
 *  and nothing in it loads. */
export function sanitizeHtml(source: string): Document {
  const doc = new window.DOMParser().parseFromString(source, "text/html")
  for (const node of queryAll(doc, REMOVED_ELEMENTS)) invoke(node, "remove")
  for (const node of queryAll(doc, "*")) {
    for (const attr of attributesOf(node)) {
      if (isNavigatingAttribute(attr)) invoke(node, "removeAttributeNode", attr)
    }
  }
  return doc
}

/** The authored document put into the shell: its head's and body's nodes
 *  imported as the sanitizer left them (never through markup again), the
 *  body's and root's own attributes carried over; what a previous fill
 *  put there goes first, so a page rewritten by its agent is whole. */
export function fillHtmlDocument(doc: Document, source: string): void {
  placeHtmlDocument(doc, sanitizeHtml(source))
}

/** An attribute carried from the parsed root or body onto the shell's.
 *  The HTML parser keeps names the DOM refuses — `<body =x>` is an
 *  attribute named `=x` by the tokenizer, and `setAttribute` throws on it
 *  — so a name the DOM will not take is dropped, and the page stands. */
const carryAttribute = (to: Element, attr: Attr): void => {
  if (attr.name.startsWith("data-tend-") || attr.name === "style") return
  try {
    setAttribute(to, attr.name, attr.value)
  } catch {
    /* Not a name this DOM takes: the page is whole without it. */
  }
}

/** The sanitizer's document placed into the shell. */
export function placeHtmlDocument(doc: Document, parsed: Document): void {
  const root = rootOf(doc)
  const head = builtin<HTMLElement | null>(doc, "head")
  const body = builtin<HTMLElement | null>(doc, "body")
  if (root === null || head === null || body === null) return
  for (const node of childNodesOf(head)) {
    if (nodeTypeOf(node) === 1 && hasAttribute(node as Element, "data-tend-own")) continue
    invoke(node, "remove")
  }
  for (const node of childNodesOf(body)) invoke(node, "remove")
  for (const holder of [root, body]) {
    for (const attr of attributesOf(holder)) {
      if (!attr.name.startsWith("data-tend-") && attr.name !== "style") invoke(holder, "removeAttributeNode", attr)
    }
  }
  const parsedRoot = rootOf(parsed)
  const parsedHead = builtin<HTMLElement | null>(parsed, "head")
  const parsedBody = builtin<HTMLElement | null>(parsed, "body")
  for (const [from, to] of [[parsedRoot, root], [parsedBody, body]] as const) {
    if (from === null) continue
    for (const attr of attributesOf(from)) carryAttribute(to, attr)
  }
  for (const [from, to] of [[parsedHead, head], [parsedBody, body]] as const) {
    if (from === null) continue
    for (const node of childNodesOf(from)) invoke(to, "appendChild", invoke<Node>(doc, "importNode", node, true))
  }
}

/** What never counts as words shown: a stylesheet, a script's leftovers,
 *  a template's content, the head. */
const SILENT_ELEMENTS = new Set(["style", "script", "template", "noscript", "head", "title"])

/** The words an element shows, as a comment quotes them: its text, less
 *  what no reader sees. */
const wordsOf = (element: Element): string => {
  const parts: string[] = []
  const walk = (node: Node): void => {
    const type = nodeTypeOf(node)
    if (type === 3) {
      parts.push(builtin<string | null>(node, "nodeValue") ?? "")
      return
    }
    if (type !== 1 || SILENT_ELEMENTS.has(localNameOf(node))) return
    /* One element's words end where the next's begin. */
    parts.push(" ")
    for (const child of childNodesOf(node)) walk(child)
    parts.push(" ")
  }
  walk(element)
  return parts.join("").trim().replace(/\s+/g, " ").slice(0, 300)
}

const boxOf = (element: Element): HtmlElementBox => {
  const rect = invoke<DOMRect>(element, "getBoundingClientRect")
  return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
}

/** The page itself, not an element in it: its root, or its body (the
 *  room below short content lands on one of them). */
export const isPageItself = (element: Element): boolean => {
  const name = localNameOf(element)
  return name === "html" || name === "body"
}

/** An element named for a comment: by its id when it has one that is its
 *  own, else by its path from the root — a selector that never ends in a
 *  combinator (the root itself is `html`) — with the words it showed. */
export function elementTarget(element: Element): HtmlElementTarget {
  const parts: string[] = []
  let current: Element | null = element
  const text = wordsOf(element)
  while (current !== null && localNameOf(current) !== "html") {
    const parent = parentOf(current)
    const id = builtin<string>(current, "id") ?? ""
    const owner = builtin<Document | null>(current, "ownerDocument")
    if (/^[a-zA-Z][\w-]*$/.test(id) && owner !== null && queryAll(owner, `#${id}`).length === 1) {
      parts.unshift(`#${id}`)
      return { selector: parts.join(" > "), text }
    }
    const name = localNameOf(current)
    const siblings = parent === null ? [current] : childrenOf(parent).filter((node) => localNameOf(node) === name)
    parts.unshift(`${name}:nth-of-type(${siblings.indexOf(current) + 1})`)
    current = parent
  }
  return { selector: parts.length === 0 ? "html" : `html > ${parts.join(" > ")}`, text }
}

/** What scrolls: a document's scrolling element, as far as a wheel asks. */
type Scrollable = { scrollTop: number; scrollHeight: number; clientHeight: number; scrollLeft: number; scrollWidth: number; clientWidth: number }

/** Whether a wheel scrolls the document itself (there is room left in the
 *  wheel's dominant direction) or belongs to the sheet under it. */
export const wheelStaysInside = (
  scroll: Scrollable,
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
  const root = rootOf(doc)
  if (root === null) return
  const style = builtin<CSSStyleDeclaration>(root, "style")
  for (const [name, value] of Object.entries(tokens)) style.setProperty(`--tend-${name}`, value)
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
    "board-green": token("board-green"),
    "board-amber": token("board-amber"),
    "board-brick": token("board-brick"),
    "board-muted": token("board-muted"),
    "board-accent": token("board-accent"),
    scheme: root.dataset.appearance === "dark" ? "dark" : "light",
  }
}

const find = (doc: Document, selector: string | undefined): Element | null => {
  if (selector === undefined) return null
  try {
    return invoke<Element | null>(doc, "querySelector", selector)
  } catch {
    /* A stale or foreign selector finds nothing. */
    return null
  }
}

/** The picking marks on a document: the crosshair while picking, the
 *  picked element's ring. Applied again whenever either changes. */
export const markHtmlDocument = (doc: Document, marks: { picking: boolean; picked?: string }): void => {
  const root = rootOf(doc)
  if (root === null) return
  if (marks.picking) setAttribute(root, "data-tend-picking", "")
  else removeAttribute(root, "data-tend-picking")
  for (const node of queryAll(doc, "[data-tend-picked]")) removeAttribute(node, "data-tend-picked")
  if (!marks.picking) {
    for (const node of queryAll(doc, "[data-tend-hover]")) removeAttribute(node, "data-tend-hover")
  }
  const picked = marks.picking ? find(doc, marks.picked) : null
  if (picked !== null) setAttribute(picked, "data-tend-picked", "")
}

/** A loaded document's locator: an element's box and words by selector. */
export const htmlFrameOf = (doc: Document): HtmlFrame => ({
  locate: (selector) => {
    const element = find(doc, selector)
    if (element === null) return undefined
    return { ...boxOf(element), text: wordsOf(element) }
  },
  reveal: (selector) => {
    const element = find(doc, selector)
    const scroller = scrollerOf(doc)
    if (element === null || scroller === null) return
    const box = boxOf(element)
    const isShown = box.y >= 0 && box.y + box.h <= scroller.clientHeight
    if (!isShown) scroller.scrollTop += box.y - REVEAL_MARGIN_PX
  },
})

/** Two fingers moving together scroll the document as far as it has room
 *  in the direction they move; what it could not take (all of it at its
 *  end, the rest past it) is handed back for the sheet to pan by. */
export const scrollDocumentBy = (
  scroller: Scrollable,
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
  let pair: { a: number; b: number; d0: number; mid0: { x: number; y: number }; mid: { x: number; y: number }; mode?: "zoom" | "scroll" } | null = null
  const hover = (next: Element | null) => {
    if (hovered === next) return
    if (hovered !== null) removeAttribute(hovered, "data-tend-hover")
    hovered = next
    if (hovered !== null) setAttribute(hovered, "data-tend-hover", "")
  }
  /** A document point, in the sheet's client space. */
  const onSheet = (point: { x: number; y: number }): { clientX: number; clientY: number } => {
    const origin = read().origin()
    return { clientX: origin.left + point.x * origin.scale, clientY: origin.top + point.y * origin.scale }
  }
  const facts = (type: HtmlPointerFacts["type"], event: PointerEvent): HtmlPointerFacts => ({
    type,
    ...onSheet({ x: event.clientX, y: event.clientY }),
    pointerId: event.pointerId,
    pointerType: event.pointerType === "" || event.pointerType === undefined ? "mouse" : event.pointerType,
    button: event.button,
    buttons: event.buttons,
    pressure: event.pressure,
    shiftKey: event.shiftKey,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
  })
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
    handlers.forward?.({ ...facts("pointercancel", event), pointerId: first[0], ...onSheet(first[1]) })
    const mid = midOf(first[1], second[1])
    pair = { a: first[0], b: second[0], d0: distance(first[1], second[1]), mid0: mid, mid }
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
        for (const [id, finger] of [[pair.a, a], [pair.b, b]] as const) {
          handlers.forward?.({ ...facts("pointerdown", event), pointerId: id, ...onSheet(finger), buttons: 1 })
        }
      } else if (distance(mid, pair.mid0) > PICK_SLOP_PX) pair.mode = "scroll"
    }
    if (pair.mode === "zoom") {
      handlers.forward?.(facts("pointermove", event))
    } else if (pair.mode === "scroll") {
      const delta = { deltaX: pair.mid.x - mid.x, deltaY: pair.mid.y - mid.y }
      const scroller = scrollerOf(doc)
      const left = scroller === null ? delta : scrollDocumentBy(scroller, delta)
      if (Math.abs(left.deltaX) > 0.5 || Math.abs(left.deltaY) > 0.5) {
        handlers.forwardWheel?.({ ...left, ...onSheet(mid), ctrlKey: false, metaKey: false })
      }
    }
    pair.mid = mid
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
      handlers.forward?.(facts(type, event))
      for (const [id, finger] of fingers) {
        handlers.forward?.({ ...facts(type, event), pointerId: id, ...onSheet(finger), buttons: 0 })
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
    const at = { x: event.clientX, y: event.clientY }
    if (isPageItself(pressed.target)) handlers.onPick?.(undefined, at)
    else handlers.onPick?.({ ...elementTarget(pressed.target), box: boxOf(pressed.target) }, at)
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
    const scroller = scrollerOf(doc)
    const zoom = event.ctrlKey === true || event.metaKey === true
    if (!zoom && scroller !== null && wheelStaysInside(scroller, event)) return
    event.preventDefault()
    /* A wheel is a mouse event in every browser; a test DOM's may carry
       no place, and then the shape's own corner stands in. */
    const at = { x: Number.isFinite(event.clientX) ? event.clientX : 0, y: Number.isFinite(event.clientY) ? event.clientY : 0 }
    handlers.forwardWheel?.({
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      ...onSheet(at),
      ctrlKey: event.ctrlKey === true,
      metaKey: event.metaKey === true,
    })
  }
  const scrolled = () => read().onScroll?.()
  const listeners: readonly (readonly [string, (event: never) => void, boolean | AddEventListenerOptions | undefined])[] = [
    ["pointerdown", down, undefined],
    ["pointermove", move, undefined],
    ["pointerup", up, undefined],
    ["pointercancel", cancel, undefined],
    ["pointerleave", leave, undefined],
    /* A click, a middle click, a long press's menu, a drag out: none of
       them takes the page anywhere. */
    ...SWALLOWED.map((type) => [type, swallow, true] as const),
    ["wheel", wheel, { passive: false }],
    ["scroll", scrolled, { passive: true }],
  ]
  for (const [type, handler, options] of listeners) listen(doc, type, handler, options)
  return () => {
    hover(null)
    for (const [type, handler, options] of listeners) unlisten(doc, type, handler, options === true)
  }
}

/** What the sheet tells and asks an HTML page: the handlers its document
 *  reads at event time, and the loaded document's frame. */
export type HtmlShapeHooks = Omit<HtmlHandlers, "origin"> & {
  /** The loaded document's frame — undefined again when it goes. */
  onFrame?: (frame: HtmlFrame | undefined) => void
}

export function HtmlShape({ html, title, onFrame, ...handlers }: HtmlShapeHooks & {
  html: string
  title: string
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  /* The latest handlers, read at event time: one installation serves
     every render. */
  const latest = useRef<Omit<HtmlHandlers, "origin">>(handlers)
  latest.current = handlers
  const { picking, picked } = handlers
  const frameOf = useRef(onFrame)
  frameOf.current = onFrame
  const uninstall = useRef<(() => void) | undefined>(undefined)
  const shown = useRef(html)
  shown.current = html
  /* The shell loaded (never the frame's first blank page): the authored
     nodes go in, then the tokens, the marks and the listeners. */
  const install = () => {
    uninstall.current?.()
    uninstall.current = undefined
    const element = frame.current
    const doc = element?.contentDocument ?? null
    if (element === null || !isHtmlShell(doc)) return
    /* A page the fill cannot finish leaves a blank shape — never one the
       sheet cannot select, move or comment on, and never an error out of
       an effect that would take the whole app down with it. */
    try {
      fillHtmlDocument(doc, shown.current)
    } catch {
      /* The shell stands, empty; the listeners go in below all the same. */
    }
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
    // The document is refilled for a new source; the handlers ride the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html])
  useEffect(() => {
    const doc = frame.current?.contentDocument ?? null
    if (isHtmlShell(doc)) markHtmlDocument(doc, latest.current)
  }, [picking, picked])
  /* The appearance flips: the tokens inside follow it. */
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return
    const observer = new MutationObserver(() => {
      const doc = frame.current?.contentDocument ?? null
      if (isHtmlShell(doc)) applyHtmlTokens(doc, readTokens())
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-appearance"] })
    return () => observer.disconnect()
  }, [])
  /* Out of the Tab order: the frame has nothing to focus, and a frame
     holding the focus would swallow every key the sheet listens for. */
  return <iframe ref={frame} title={`HTML ${title}`} sandbox="allow-same-origin" srcDoc={HTML_SHELL} onLoad={install} tabIndex={-1}
    className="h-full w-full border-0 bg-transparent" />
}
