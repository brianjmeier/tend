
import { useEffect, useRef } from "react"

import type { BoardCommentBox, BoardCommentElement } from "../../../boards/src/board-comments"
import { BOARD_COLORS, decodeBoardTarget, type BoardTarget, type Refuse } from "../../../boards/src/board-geometry"
import type { BoardGoMark } from "../../../kit/src/board"
import { PAGE_NAVIGATING_ATTRIBUTES, PAGE_POLICY, PAGE_REMOVED_ELEMENTS } from "../../../boards/src/page-policy"
import type { DiagramResult } from "./mermaid-render"
import { PAGE_KIT_STYLE } from "./page-kit"

export type HtmlElementBox = BoardCommentBox

export type HtmlElementTarget = BoardCommentElement

export type HtmlPoint = { readonly x: number; readonly y: number }

export type HtmlLayout = {
  readonly watchHeight: (doc: Document, onHeight: (height: number) => void) => () => void
  readonly elementAt: (doc: Document, at: HtmlPoint) => Element | null
}

export type HtmlFrame = {
  locate: (selector: string) => (HtmlElementBox & { text: string }) | undefined
  pick: (at: HtmlPoint) => HtmlElementTarget | undefined
  hover: (at: HtmlPoint | null) => void
  linkAt: (at: HtmlPoint) => BoardTarget | undefined
  links: () => readonly BoardTarget[]
}

export const HTML_PAGE_MAX_PX = 20_000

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

export type HtmlTokens = Readonly<Record<string, string>>

const DEFAULT_STYLE = [
  "html{background:var(--tend-surface);color:var(--tend-ink);color-scheme:var(--tend-scheme);overflow:hidden}",
  "body{margin:0}",
  "[data-tend-hover]{outline:2px solid var(--tend-accent);outline-offset:1px}",
  "[data-tend-picked]{outline:2px solid var(--tend-accent);outline-offset:1px;background-color:var(--tend-accent-wash)}",
  "[data-tend-board-go]{cursor:pointer}",
  "[data-tend-board-glyph]{display:inline-flex;align-items:center;gap:.2em;margin-left:.3em;vertical-align:-.1em;color:var(--tend-accent);font-size:.8em;line-height:1}",
  "[data-tend-board-glyph] svg{width:1.1em;height:1.1em;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}",
  "[data-tend-board-glyph=stale]{color:var(--tend-muted)}",
  PAGE_KIT_STYLE,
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


const NAVIGATING_ATTRIBUTES: ReadonlySet<string> = new Set(PAGE_NAVIGATING_ATTRIBUTES)
const isNavigatingAttribute = (attr: Attr): boolean => {
  const local = (attr.localName ?? attr.name).toLowerCase()
  const whole = attr.name.toLowerCase()
  return /^on/i.test(local) || NAVIGATING_ATTRIBUTES.has(local) || NAVIGATING_ATTRIBUTES.has(whole.slice(whole.indexOf(":") + 1))
}

const REMOVED_ELEMENTS = [...new Set([...PAGE_REMOVED_ELEMENTS, ...PAGE_REMOVED_ELEMENTS.map((name) => name.toLowerCase())])].join(",")

const POLICY = PAGE_POLICY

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
      if (isNavigatingAttribute(attr) || attr.name.toLowerCase().startsWith("data-tend-")) invoke(node, "removeAttributeNode", attr)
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
    if (type !== 1 || SILENT_ELEMENTS.has(localNameOf(node)) || hasAttribute(node as Element, GLYPH)) return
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

const GO = "data-tend-board-go"
const GLYPH = "data-tend-board-glyph"
const SVG_NS = "http://www.w3.org/2000/svg"
const ARROW_PATHS = ["M7 7h10v10", "M7 17 17 7"]

const closest = (element: Element, selector: string): Element | null => invoke<Element | null>(element, "closest", selector)

const PAGE_TARGET_ATTRIBUTES = [
  ["board", "data-board-link"],
  ["session", "data-board-session"],
  ["station", "data-board-station"],
  ["shape", "data-board-shape"],
] as const

const NOT_A_TARGET = new Error("not a board target")

const refuseTarget: Refuse = () => {
  throw NOT_A_TARGET
}

const pageTargetOf = (element: Element): BoardTarget | undefined => {
  const asked = Object.fromEntries(
    PAGE_TARGET_ATTRIBUTES.flatMap(([key, name]) => {
      const value = invoke<string | null>(element, "getAttribute", name)
      return value === null || value === "" ? [] : [[key, value]]
    }),
  )
  try {
    return decodeBoardTarget(asked, "page link", refuseTarget)
  } catch {
    return undefined
  }
}

export const PLAIN_GOES = (to: BoardTarget): BoardGoMark => ({ board: to.board, title: to.board, standing: { kind: "live" } })

const markBoardLink = (doc: Document, node: Element, mark: BoardGoMark): void => {
  setAttribute(node, GO, "")
  const glyph = invoke<Element>(doc, "createElement", "span")
  setAttribute(glyph, GLYPH, mark.standing.kind === "live" ? "" : "stale")
  setAttribute(glyph, "title", mark.title)
  const svg = invoke<Element>(doc, "createElementNS", SVG_NS, "svg")
  setAttribute(svg, "viewBox", "0 0 24 24")
  setAttribute(svg, "aria-hidden", "true")
  for (const d of ARROW_PATHS) {
    const path = invoke<Element>(doc, "createElementNS", SVG_NS, "path")
    setAttribute(path, "d", d)
    invoke(svg, "appendChild", path)
  }
  invoke(glyph, "appendChild", svg)
  if (mark.standing.kind === "stale" && mark.standing.word !== null) invoke(glyph, "appendChild", invoke(doc, "createTextNode", mark.standing.word))
  invoke(node, "appendChild", glyph)
}

export const markBoardLinks = (doc: Document, goes: (to: BoardTarget) => BoardGoMark): void => {
  for (const glyph of queryAll(doc, `[${GLYPH}]`)) invoke(glyph, "remove")
  for (const node of queryAll(doc, `[${GO}]`)) removeAttribute(node, GO)
  for (const node of queryAll(doc, "[data-board-link]")) {
    const to = pageTargetOf(node)
    if (to !== undefined) markBoardLink(doc, node, goes(to))
  }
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

export const applyHtmlTokens = (doc: Document, tokens: HtmlTokens): void => {
  const root = rootOf(doc)
  if (root === null) return
  const style = builtin<CSSStyleDeclaration>(root, "style")
  for (const [name, value] of Object.entries(tokens)) style.setProperty(`--tend-${name}`, value)
}

const PAGE_TOKENS = ["muted", "faint", "line", "line-strong", "card", "green", "amber", "red", "red-wash", "warning-text"] as const

const readTokens = (): HtmlTokens => {
  const root = document.documentElement
  const style = getComputedStyle(root)
  const token = (name: string) => style.getPropertyValue(`--color-${name}`).trim()
  return {
    surface: token("surface"),
    ink: token("ink"),
    accent: token("accent"),
    "accent-wash": token("accent-wash"),
    ...Object.fromEntries(PAGE_TOKENS.map((name) => [name, token(name)])),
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
  for (const node of queryAll(doc, "[data-tend-picked]")) removeAttribute(node, "data-tend-picked")
  if (!marks.picking) {
    for (const node of queryAll(doc, "[data-tend-hover]")) removeAttribute(node, "data-tend-hover")
  }
  const picked = marks.picking ? find(doc, marks.picked) : null
  if (picked !== null) setAttribute(picked, "data-tend-picked", "")
}

export const browserHtmlLayout: HtmlLayout = {
  watchHeight: (doc, onHeight) => {
    const root = rootOf(doc)
    if (root === null || typeof ResizeObserver === "undefined") return () => {}
    const observer = new ResizeObserver(() => onHeight(Math.ceil(boxOf(root).h)))
    observer.observe(root)
    return () => observer.disconnect()
  },
  elementAt: (doc, at) => invoke<Element | null>(doc, "elementFromPoint", at.x, at.y),
}

export const htmlFrameOf = (doc: Document, layout: HtmlLayout): HtmlFrame => {
  let hovered: Element | null = null
  const elementAt = (at: HtmlPoint): Element | null => {
    const found = layout.elementAt(doc, at)
    if (found === null || isPageItself(found)) return null
    const glyph = closest(found, `[${GLYPH}]`)
    return glyph === null ? found : parentOf(glyph)
  }
  return {
    locate: (selector) => {
      const element = find(doc, selector)
      if (element === null) return undefined
      return { ...boxOf(element), text: wordsOf(element) }
    },
    pick: (at) => {
      const element = elementAt(at)
      return element === null ? undefined : { ...elementTarget(element), box: boxOf(element) }
    },
    linkAt: (at) => {
      const found = layout.elementAt(doc, at)
      const glyph = found === null ? null : closest(found, `[${GLYPH}]`)
      const host = glyph === null ? null : parentOf(glyph)
      return host === null ? undefined : pageTargetOf(host)
    },
    links: () => queryAll(doc, `[${GO}]`).flatMap((node) => pageTargetOf(node) ?? []),
    hover: (at) => {
      const under = at === null ? null : elementAt(at)
      const next = under !== null && hasAttribute(under, "data-tend-picked") ? null : under
      if (hovered === next) return
      if (hovered !== null) removeAttribute(hovered, "data-tend-hover")
      hovered = next
      if (hovered !== null) setAttribute(hovered, "data-tend-hover", "")
    },
  }
}

export type PageDiagrams = {
  readonly theme: string
  readonly draw: (id: string, source: string) => Promise<DiagramResult>
}

export const NO_PAGE_DIAGRAMS: PageDiagrams = {
  theme: "none",
  draw: () => Promise.resolve({ error: { message: "Diagrams are not drawn here" } }),
}

const DIAGRAM_BLOCKS = "pre.mermaid"

export const drawPageDiagrams = async (doc: Document, diagrams: PageDiagrams, prefix: string, isCurrent: () => boolean): Promise<boolean> => {
  const blocks = queryAll(doc, DIAGRAM_BLOCKS)
  if (blocks.length === 0) return false
  const drawn = await Promise.all(blocks.map((block, index) => diagrams.draw(`${prefix}-${index}`, builtin<string>(block, "textContent") ?? "")))
  if (!isCurrent()) return false
  blocks.forEach((block, index) => {
    const figure = invoke<Element>(doc, "createElement", "figure")
    setAttribute(figure, "class", "tend-diagram")
    const id = invoke<string | null>(block, "getAttribute", "id")
    if (id !== null) setAttribute(figure, "id", id)
    const result = drawn[index]!
    if ("svg" in result) {
      const svg = new window.DOMParser().parseFromString(result.svg, "image/svg+xml").documentElement
      invoke(figure, "appendChild", invoke(doc, "importNode", svg, true))
    } else {
      setAttribute(figure, "data-tend-diagram-error", "")
      const reason = "error" in result ? result.error.message : "The diagram could not be drawn"
      invoke(figure, "appendChild", invoke(doc, "createTextNode", `${reason}\n${builtin<string>(block, "textContent") ?? ""}`))
    }
    invoke(block, "replaceWith", figure)
  })
  return true
}

export type HtmlShapeHooks = {
  readonly goes: (to: BoardTarget) => BoardGoMark
  readonly picking: boolean
  readonly picked?: string
  readonly layout: HtmlLayout
  readonly diagrams: PageDiagrams
  readonly onFrame: (frame: HtmlFrame | undefined) => void
  readonly onHeight: (height: number) => void
}

export function HtmlShape({ html, title, ...hooks }: HtmlShapeHooks & {
  html: string
  title: string
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const latest = useRef<HtmlShapeHooks>(hooks)
  latest.current = hooks
  const { picking, picked } = hooks
  const uninstall = useRef<(() => void) | undefined>(undefined)
  const shown = useRef(html)
  shown.current = html
  const install = () => {
    uninstall.current?.()
    uninstall.current = undefined
    const doc = frame.current?.contentDocument ?? null
    if (!isHtmlShell(doc)) return
    try {
      fillHtmlDocument(doc, shown.current)
    } catch {
    }
    markBoardLinks(doc, latest.current.goes)
    applyHtmlTokens(doc, readTokens())
    markHtmlDocument(doc, latest.current)
    const { layout } = latest.current
    const stop = layout.watchHeight(doc, (height) => {
      if (height > 0) latest.current.onHeight(Math.min(height, HTML_PAGE_MAX_PX))
    })
    latest.current.onFrame(htmlFrameOf(doc, layout))
    let current = true
    void drawPageDiagrams(doc, latest.current.diagrams, `page-${title}`, () => current).then((replaced) => {
      if (current && replaced) latest.current.onFrame(htmlFrameOf(doc, layout))
    })
    uninstall.current = () => {
      current = false
      stop()
      latest.current.onFrame(undefined)
    }
  }
  useEffect(() => {
    install()
    return () => {
      uninstall.current?.()
      uninstall.current = undefined
    }
  }, [html, hooks.diagrams.theme])
  useEffect(() => {
    const doc = frame.current?.contentDocument ?? null
    if (isHtmlShell(doc)) markHtmlDocument(doc, latest.current)
  }, [picking, picked])
  const { goes } = hooks
  useEffect(() => {
    const doc = frame.current?.contentDocument ?? null
    if (isHtmlShell(doc)) markBoardLinks(doc, goes)
  }, [goes])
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
    className="pointer-events-none h-full w-full border-0 bg-transparent" />
}
