
import { useEffect, useRef } from "react"

import type { BoardCommentBox, BoardCommentElement } from "../../../boards/src/board-comments"
import { BOARD_COLORS } from "../../../boards/src/board-geometry"

export type HtmlElementBox = BoardCommentBox

export type HtmlElementTarget = BoardCommentElement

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

export type HtmlWheelFacts = {
  deltaX: number
  deltaY: number
  clientX: number
  clientY: number
  ctrlKey: boolean
  metaKey: boolean
}

export type HtmlFrame = {
  locate: (selector: string) => (HtmlElementBox & { text: string }) | undefined
  reveal: (selector: string) => void
}

const REVEAL_MARGIN_PX = 16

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
  picking: boolean
  picked?: string
  origin: () => { left: number; top: number; scale: number }
  forward?: (facts: HtmlPointerFacts) => void
  forwardWheel?: (facts: HtmlWheelFacts) => void
  onPick?: (target: HtmlElementTarget | undefined, at: { x: number; y: number }) => void
  onScroll?: () => void
}

export const PICK_SLOP_PX = 6
export const PINCH_SLOP_PX = 16

export type HtmlTokens = Readonly<Record<string, string>>

const DEFAULT_STYLE = [
  "html{background:var(--tend-surface);color:var(--tend-ink);color-scheme:var(--tend-scheme);touch-action:none;overscroll-behavior:none}",
  "body{margin:0}",
  "html[data-tend-picking] *{cursor:crosshair}",
  "[data-tend-hover]{outline:2px solid var(--tend-accent);outline-offset:1px}",
  "[data-tend-picked]{outline:2px solid var(--tend-accent);outline-offset:1px;background-color:var(--tend-accent-wash)}",
].join("")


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


const NAVIGATING_ATTRIBUTES = new Set(["href", "action", "formaction", "target", "srcdoc", "autofocus", "ping", "shadowrootmode"])
const isNavigatingAttribute = (attr: Attr): boolean => {
  const local = (attr.localName ?? attr.name).toLowerCase()
  const whole = attr.name.toLowerCase()
  return /^on/i.test(local) || NAVIGATING_ATTRIBUTES.has(local) || NAVIGATING_ATTRIBUTES.has(whole.slice(whole.indexOf(":") + 1))
}

const REMOVED_ELEMENTS = "script,iframe,frame,object,embed,base,meta,link,template,set,animate,animateMotion,animateTransform,animatemotion,animatetransform"

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"

export const HTML_SHELL = `<!doctype html><html data-tend-shell=""><head><meta data-tend-own="" http-equiv="Content-Security-Policy" content="${POLICY}"><style data-tend-own="">${DEFAULT_STYLE}</style></head><body></body></html>`

export const isHtmlShell = (doc: Document | null): doc is Document => {
  const root = doc === null ? null : rootOf(doc)
  return root !== null && hasAttribute(root, "data-tend-shell")
}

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

export function fillHtmlDocument(doc: Document, source: string): void {
  placeHtmlDocument(doc, sanitizeHtml(source))
}

const carryAttribute = (to: Element, attr: Attr): void => {
  if (attr.name.startsWith("data-tend-") || attr.name === "style") return
  try {
    setAttribute(to, attr.name, attr.value)
  } catch {
  }
}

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

const SILENT_ELEMENTS = new Set(["style", "script", "template", "noscript", "head", "title"])

const wordsOf = (element: Element): string => {
  const parts: string[] = []
  const walk = (node: Node): void => {
    const type = nodeTypeOf(node)
    if (type === 3) {
      parts.push(builtin<string | null>(node, "nodeValue") ?? "")
      return
    }
    if (type !== 1 || SILENT_ELEMENTS.has(localNameOf(node))) return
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

export const isPageItself = (element: Element): boolean => {
  const name = localNameOf(element)
  return name === "html" || name === "body"
}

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

type Scrollable = { scrollTop: number; scrollHeight: number; clientHeight: number; scrollLeft: number; scrollWidth: number; clientWidth: number }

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
    ...Object.fromEntries(BOARD_COLORS.map((color) => [`board-${color}`, token(`board-${color}`)])),
    scheme: root.dataset.appearance === "dark" ? "dark" : "light",
  }
}

const find = (doc: Document, selector: string | undefined): Element | null => {
  if (selector === undefined) return null
  try {
    return invoke<Element | null>(doc, "querySelector", selector)
  } catch {
    return null
  }
}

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

export function installHtmlDocument(doc: Document, read: () => HtmlHandlers): () => void {
  let press: { x: number; y: number; target: Element } | null = null
  let hovered: Element | null = null
  const fingers = new Map<number, { x: number; y: number }>()
  const spent = new Set<number>()
  let pair: { a: number; b: number; d0: number; mid0: { x: number; y: number }; mid: { x: number; y: number }; mode?: "zoom" | "scroll" } | null = null
  const hover = (next: Element | null) => {
    if (hovered === next) return
    if (hovered !== null) removeAttribute(hovered, "data-tend-hover")
    hovered = next
    if (hovered !== null) setAttribute(hovered, "data-tend-hover", "")
  }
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

export type HtmlShapeHooks = Omit<HtmlHandlers, "origin"> & {
  onFrame?: (frame: HtmlFrame | undefined) => void
}

export function HtmlShape({ html, title, onFrame, ...handlers }: HtmlShapeHooks & {
  html: string
  title: string
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const latest = useRef<Omit<HtmlHandlers, "origin">>(handlers)
  latest.current = handlers
  const { picking, picked } = handlers
  const frameOf = useRef(onFrame)
  frameOf.current = onFrame
  const uninstall = useRef<(() => void) | undefined>(undefined)
  const shown = useRef(html)
  shown.current = html
  const install = () => {
    uninstall.current?.()
    uninstall.current = undefined
    const element = frame.current
    const doc = element?.contentDocument ?? null
    if (element === null || !isHtmlShell(doc)) return
    try {
      fillHtmlDocument(doc, shown.current)
    } catch {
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
  }, [html])
  useEffect(() => {
    const doc = frame.current?.contentDocument ?? null
    if (isHtmlShell(doc)) markHtmlDocument(doc, latest.current)
  }, [picking, picked])
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return
    const observer = new MutationObserver(() => {
      const doc = frame.current?.contentDocument ?? null
      if (isHtmlShell(doc)) applyHtmlTokens(doc, readTokens())
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-appearance"] })
    return () => observer.disconnect()
  }, [])
  return <iframe ref={frame} title={`HTML ${title}`} sandbox="allow-same-origin" srcDoc={HTML_SHELL} onLoad={install} tabIndex={-1}
    className="h-full w-full border-0 bg-transparent" />
}
