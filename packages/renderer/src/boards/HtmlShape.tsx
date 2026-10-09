import { useEffect, useRef, useState } from "react"

import type { BoardCommentBox, BoardCommentElement } from "../../../boards/src/board-comments"
import { BOARD_COLORS, type BoardTarget } from "../../../boards/src/board-geometry"
import type { BoardGoMark } from "../../../kit/src/board"
import { PAGE_LINK_ATTRIBUTES, PAGE_NAVIGATING_ATTRIBUTES, PAGE_POLICY, PAGE_REMOVED_ELEMENTS, pageLinkTargetOf } from "../../../boards/src/page-policy"
import type { DiagramResult } from "./mermaid-render"
import { openPageBridge, PAGE_BRIDGE_SCRIPT, PAGE_WATCH_MAX, type PageBox, type PageBridge, type PageDrawn, type PageEvent, type PageFrames, type PageKeys, type PageLinkAttributes, type PagePoint } from "./page-bridge"
import { PAGE_KIT_STYLE } from "./page-kit"

export type HtmlElementBox = BoardCommentBox

export type HtmlElementTarget = BoardCommentElement

export type HtmlPoint = PagePoint

export type HtmlFrame = {
  readonly locate: (selector: string) => (HtmlElementBox & { text: string }) | undefined
  readonly measures: (selector: string) => boolean
  readonly pick: (at: HtmlPoint) => HtmlElementTarget | undefined
  readonly linkAt: (at: HtmlPoint) => BoardTarget | undefined
  readonly links: () => readonly BoardTarget[]
}

export const HTML_PAGE_MAX_PX = 20_000

export const PAGE_LEFT_WORDS = "This page tried to leave the board; it is shown without scripts"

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

export const HTML_SHELL = `<!doctype html><html data-tend-shell=""><head><meta data-tend-own="" http-equiv="Content-Security-Policy" content="${PAGE_POLICY}"><script data-tend-own="">${PAGE_BRIDGE_SCRIPT}</script><style data-tend-own="">${DEFAULT_STYLE}</style></head><body></body></html>`

const PAGE_SANITIZER = { elements: [...PAGE_REMOVED_ELEMENTS], attributes: [...PAGE_NAVIGATING_ATTRIBUTES] }

export const PLAIN_GOES = (to: BoardTarget): BoardGoMark => ({ board: to.board, title: to.board, standing: { kind: "live" } })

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

export type PageDiagrams = {
  readonly theme: string
  readonly draw: (id: string, source: string) => Promise<DiagramResult>
}

export const NO_PAGE_DIAGRAMS: PageDiagrams = {
  theme: "none",
  draw: () => Promise.resolve({ error: { message: "Diagrams are not drawn here" } }),
}

const drawnOf = (result: DiagramResult): PageDrawn => {
  if ("svg" in result) return { svg: result.svg }
  if ("error" in result) return { reason: result.error.message }
  return { reason: "The diagram could not be drawn" }
}

const targetOfLink = (attributes: PageLinkAttributes): BoardTarget | undefined => {
  const byName: Readonly<Record<string, string | null>> = {
    [PAGE_LINK_ATTRIBUTES.board]: attributes.board,
    [PAGE_LINK_ATTRIBUTES.session]: attributes.session,
    [PAGE_LINK_ATTRIBUTES.station]: attributes.station,
    [PAGE_LINK_ATTRIBUTES.shape]: attributes.shape,
  }
  return pageLinkTargetOf((name) => byName[name] ?? null)
}

const PRESS_POINTER_ID = 2_147_483_000
const PRESS_SLOP_PX = 1

type HeldPress = { readonly at: HtmlPoint; readonly pick: HtmlElementTarget | null; readonly link: BoardTarget | null }

const near = (a: HtmlPoint, b: HtmlPoint): boolean => Math.abs(a.x - b.x) <= PRESS_SLOP_PX && Math.abs(a.y - b.y) <= PRESS_SLOP_PX

type PageMirror = {
  readonly frame: HtmlFrame
  readonly boxes: (boxes: ReadonlyMap<string, PageBox | null>) => void
  readonly links: (targets: readonly (BoardTarget | undefined)[]) => void
  readonly targets: () => readonly (BoardTarget | undefined)[]
  readonly pressing: (press: HeldPress, run: () => void) => void
}

const mirrorOf = (watch: (selectors: readonly string[]) => void): PageMirror => {
  let boxes: ReadonlyMap<string, PageBox | null> = new Map()
  let targets: readonly (BoardTarget | undefined)[] = []
  let held: HeldPress | null = null
  const wanted = new Set<string>()
  let flushing = false
  const want = (selector: string) => {
    if (wanted.has(selector) || wanted.size >= PAGE_WATCH_MAX) return
    wanted.add(selector)
    if (flushing) return
    flushing = true
    queueMicrotask(() => {
      flushing = false
      watch([...wanted])
    })
  }
  const frame: HtmlFrame = {
    locate: (selector) => {
      want(selector)
      return boxes.get(selector) ?? undefined
    },
    measures: (selector) => boxes.has(selector),
    pick: (at) => (held !== null && near(held.at, at) ? held.pick ?? undefined : undefined),
    linkAt: (at) => (held !== null && near(held.at, at) ? held.link ?? undefined : undefined),
    links: () => targets.flatMap((target) => target ?? []),
  }
  return {
    frame,
    boxes: (next) => { boxes = next },
    links: (next) => { targets = next },
    targets: () => targets,
    pressing: (press, run) => {
      held = press
      try {
        run()
      } finally {
        held = null
      }
    },
  }
}

const markOf = (mark: BoardGoMark) => ({
  title: mark.title,
  live: mark.standing.kind === "live",
  word: mark.standing.kind === "stale" ? mark.standing.word : null,
})

const clientOf = (element: HTMLIFrameElement, at: HtmlPoint): HtmlPoint => {
  const rect = element.getBoundingClientRect()
  const scale = element.clientWidth > 0 ? rect.width / element.clientWidth : 1
  return { x: rect.left + at.x * scale, y: rect.top + at.y * scale }
}

const modifiersOf = (keys: PageKeys) => ({ metaKey: keys.meta, ctrlKey: keys.ctrl, shiftKey: keys.shift, altKey: keys.alt })

const BOARD_WHEEL_LINE_PX = 16

const wordsOf = (element: Element): string => (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 300)

export type PageOutline = { readonly title: string; readonly headings: readonly string[] }

const OUTLINES_HELD = 64
const outlines = new Map<string, PageOutline>()

export const pageOutlineOf = (html: string, untitled: string): PageOutline => {
  const held = outlines.get(html)
  if (held !== undefined) return held
  const doc = new window.DOMParser().parseFromString(html, "text/html")
  const heads = [...doc.querySelectorAll("h1,h2")].map(wordsOf).filter((words) => words !== "")
  const named = doc.title.trim()
  const title = named !== "" ? named : heads[0] ?? untitled
  const outline = { title, headings: heads.filter((words) => words !== title) }
  if (outlines.size >= OUTLINES_HELD) outlines.delete(outlines.keys().next().value!)
  outlines.set(html, outline)
  return outline
}

export function HtmlPageStandIn({ box, outline }: {
  box: HtmlElementBox
  outline: PageOutline
}) {
  return <foreignObject x={box.x} y={box.y} width={box.w} height={box.h} className="pointer-events-none" data-page-stand-in="">
    <div role="img" aria-label={outline.title} className="h-full overflow-hidden font-sans" style={{ padding: box.w / 16 }}>
      <div className="line-clamp-2 font-semibold text-ink" style={{ fontSize: box.w / 8, lineHeight: 1.3 }}>{outline.title}</div>
      {outline.headings.map((words, index) =>
        <div key={index} className="truncate text-muted" style={{ fontSize: box.w / 14, lineHeight: 1.6 }}>{words}</div>)}
    </div>
  </foreignObject>
}

export type HtmlShapeHooks = {
  readonly goes: (to: BoardTarget) => BoardGoMark
  readonly picking: boolean
  readonly picked?: string
  readonly live: boolean
  readonly frames: PageFrames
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
  const shown = useRef(html)
  shown.current = html
  const bridge = useRef<PageBridge | null>(null)
  const mirror = useRef<PageMirror | null>(null)
  const revision = useRef(0)
  const [retiredAt, setRetiredAt] = useState<string | null>(null)
  const { picking, picked, goes, live } = hooks

  const sendPage = () => {
    revision.current += 1
    bridge.current?.send({
      kind: "page",
      revision: revision.current,
      html: shown.current,
      policy: PAGE_SANITIZER,
      tokens: readTokens(),
      picking: latest.current.picking,
      picked: latest.current.picked ?? null,
    })
  }

  const sendLinkMarks = () => {
    const held = mirror.current
    if (held === null) return
    bridge.current?.send({ kind: "link-marks", marks: held.targets().map((target) => (target === undefined ? null : markOf(latest.current.goes(target)))) })
  }

  const dispatch = (event: Event) => frame.current?.dispatchEvent(event)

  const onEvent = (event: PageEvent) => {
    const element = frame.current
    const held = mirror.current
    if (element === null || held === null) return
    const view = element.ownerDocument.defaultView
    if (view === null) return
    switch (event.kind) {
      case "height":
        if (event.px > 0) latest.current.onHeight(Math.min(event.px, HTML_PAGE_MAX_PX))
        return
      case "boxes":
        held.boxes(event.boxes)
        latest.current.onFrame(held.frame)
        return
      case "links":
        held.links(event.links.map(targetOfLink))
        sendLinkMarks()
        latest.current.onFrame(held.frame)
        return
      case "diagrams": {
        const asked = revision.current
        if (event.revision !== asked) return
        const { diagrams } = latest.current
        void Promise.all(event.sources.map((source, index) => diagrams.draw(`page-${title}-${index}`, source))).then((drawn) => {
          if (revision.current === asked) bridge.current?.send({ kind: "diagrams", revision: asked, drawn: drawn.map(drawnOf) })
        })
        return
      }
      case "wheel": {
        const at = clientOf(element, event.at)
        const lines = event.mode === 0 ? 1 : BOARD_WHEEL_LINE_PX
        dispatch(new view.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: event.dx * lines, deltaY: event.dy * lines, clientX: at.x, clientY: at.y, ctrlKey: event.zoom }))
        return
      }
      case "press": {
        const at = clientOf(element, event.at)
        const link = event.link === null ? undefined : held.targets()[event.link]
        const press = { bubbles: true, cancelable: true, composed: true, pointerId: PRESS_POINTER_ID, pointerType: event.pointer, isPrimary: true, button: 0, clientX: at.x, clientY: at.y, ...modifiersOf(event.keys) }
        held.pressing({ at: event.at, pick: event.pick, link: link ?? null }, () => {
          dispatch(new view.PointerEvent("pointerdown", { ...press, buttons: 1 }))
          dispatch(new view.PointerEvent("pointerup", { ...press, buttons: 0 }))
        })
        return
      }
      case "key":
        if (event.key === "Escape" && event.type === "keydown") {
          bridge.current?.send({ kind: "clear-selection" })
          element.blur()
          element.parentElement?.closest<HTMLElement | SVGElement>("[tabindex]")?.focus()
        }
        dispatch(new view.KeyboardEvent(event.type, { bubbles: true, cancelable: true, key: event.key, code: event.code, repeat: event.repeat, ...modifiersOf(event.keys) }))
        return
    }
  }

  const close = () => {
    bridge.current?.close()
    bridge.current = null
    mirror.current = null
  }

  const retire = () => {
    close()
    latest.current.onFrame(undefined)
    setRetiredAt(shown.current)
  }

  const onLoad = () => {
    if (bridge.current !== null) {
      retire()
      return
    }
    const element = frame.current
    if (element === null) return
    const held = mirrorOf((selectors) => bridge.current?.send({ kind: "watch", selectors }))
    mirror.current = held
    try {
      bridge.current = openPageBridge(element, latest.current.frames, onEvent)
    } catch {
      retire()
      return
    }
    sendPage()
  }

  useEffect(() => {
    if (bridge.current !== null) sendPage()
  }, [html, hooks.diagrams.theme])
  useEffect(() => {
    bridge.current?.send({ kind: "marks", picking, picked: picked ?? null })
  }, [picking, picked])
  useEffect(() => {
    sendLinkMarks()
  }, [goes])
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return
    const observer = new MutationObserver(() => bridge.current?.send({ kind: "tokens", tokens: readTokens() }))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-appearance"] })
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const element = frame.current
    if (element === null) return
    const owner = element.ownerDocument
    const elsewhere = (event: Event) => {
      if (event.target !== frame.current) bridge.current?.send({ kind: "clear-selection" })
    }
    owner.addEventListener("pointerdown", elsewhere, true)
    return () => owner.removeEventListener("pointerdown", elsewhere, true)
  }, [])
  useEffect(() => () => {
    close()
    latest.current.onFrame(undefined)
  }, [])

  if (retiredAt === html) {
    return <div role="alert" className="flex h-full w-full items-center justify-center bg-surface p-4 type-stamp text-muted">{PAGE_LEFT_WORDS}</div>
  }
  return <iframe ref={frame} title={`HTML ${title}`} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={HTML_SHELL} onLoad={onLoad} tabIndex={-1}
    className={`${live ? "pointer-events-auto" : "pointer-events-none"} h-full w-full border-0 bg-transparent`} />
}
