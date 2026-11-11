import { useEffect, useRef, type RefObject } from "react"

import type { BoardLink } from "../../../boards/src/board-geometry"
import type { BoardGoMark } from "../../../kit/src/board"
import { pinchWheelDeltaY } from "./board-wheel"
import { openPageBridge, PAGE_WATCH_MAX, type PageAnchorPick, type PageBox, type PageBridge, type PageDrawn, type PageEvent, type PageKeys, type PageLinkAttributes, type PageOrder, type PagePoint } from "./page-bridge"
import type { HtmlElementTarget, HtmlFrame, HtmlShapeHooks } from "./HtmlShape"

export const PAGE_READY_MS = 4000

type HeldPress = { readonly at: PagePoint; readonly pick: HtmlElementTarget | null; readonly link: BoardLink | null }

const PRESS_POINTER_ID = 2_147_483_000
const PRESS_SLOP_PX = 1

const near = (a: PagePoint, b: PagePoint): boolean => Math.abs(a.x - b.x) <= PRESS_SLOP_PX && Math.abs(a.y - b.y) <= PRESS_SLOP_PX

type PageMirror = {
  readonly frame: HtmlFrame
  readonly boxes: (boxes: ReadonlyMap<string, PageBox | null>) => void
  readonly links: (targets: readonly (BoardLink | undefined)[]) => void
  readonly targets: () => readonly (BoardLink | undefined)[]
  readonly pressing: (press: HeldPress, run: () => void) => void
  readonly watched: () => readonly string[]
}

export const pageMirrorOf = (watch: (selectors: readonly string[]) => void, anchorAt: HtmlFrame["anchorAt"], scrollRegion: HtmlFrame["scrollRegion"], editAt: HtmlFrame["editAt"]): PageMirror => {
  let boxes: ReadonlyMap<string, PageBox | null> = new Map()
  let targets: readonly (BoardLink | undefined)[] = []
  let held: HeldPress | null = null
  const wanted = new Set<string>()
  let flushing = false
  const flush = () => {
    if (flushing) return
    flushing = true
    queueMicrotask(() => {
      flushing = false
      watch([...wanted])
    })
  }
  const want = (selector: string) => {
    if (wanted.has(selector)) {
      wanted.delete(selector)
      wanted.add(selector)
      return
    }
    wanted.add(selector)
    const oldest = wanted.size > PAGE_WATCH_MAX ? wanted.values().next().value : undefined
    if (oldest !== undefined) wanted.delete(oldest)
    flush()
  }
  const frame: HtmlFrame = {
    editAt,
    scrollRegion,
    anchorAt,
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
    watched: () => [...wanted],
  }
}

const markOf = (mark: BoardGoMark) => ({
  title: mark.title,
  live: mark.standing.kind === "live",
  word: mark.standing.kind === "stale" ? mark.standing.word : null,
})

const clientOf = (element: HTMLIFrameElement, at: PagePoint): PagePoint => {
  const rect = element.getBoundingClientRect()
  const scale = element.clientWidth > 0 ? rect.width / element.clientWidth : 1
  return { x: rect.left + at.x * scale, y: rect.top + at.y * scale }
}

const modifiersOf = (keys: PageKeys) => ({ metaKey: keys.meta, ctrlKey: keys.ctrl, shiftKey: keys.shift, altKey: keys.alt })

export type PageDocumentNews =
  | { readonly kind: "height"; readonly px: number }
  | { readonly kind: "frame"; readonly frame: HtmlFrame | undefined }
  | { readonly kind: "left" }
  | { readonly kind: "broken"; readonly reason: string }

export type PageDocumentProps = {
  readonly nonce: string
  readonly html: string
  readonly title: string
  readonly frameTitle: string
  readonly shell: string
  readonly shown: boolean
  readonly hooks: RefObject<HtmlShapeHooks>
  readonly pageOrder: (html: string, revision: number, picking: boolean, picked: string | null, passwords: boolean) => PageOrder
  readonly tokens: () => Readonly<Record<string, string>>
  readonly targetOf: (attributes: PageLinkAttributes) => BoardLink | undefined
  readonly drawnOf: (result: Awaited<ReturnType<HtmlShapeHooks["diagrams"]["draw"]>>) => PageDrawn
  readonly onNews: (nonce: string, news: PageDocumentNews) => void
}

export function PageDocument({ nonce, html, title, frameTitle, shell, shown, hooks, pageOrder, tokens, targetOf, drawnOf, onNews }: PageDocumentProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const bridge = useRef<PageBridge | null>(null)
  const mirror = useRef<ReturnType<typeof pageMirrorOf> | null>(null)
  const picks = useRef(new Map<number, { readonly answer: (pick: PageAnchorPick | null) => void; readonly stop: () => void }>())
  const scrolls = useRef(new Map<number, { readonly answer: (dx: number) => void; readonly stop: () => void; readonly dx: number }>())
  const editingRequests = useRef(new Map<number, { readonly answer: (started: boolean) => void; readonly stop: () => void }>())
  const nextPick = useRef(0)
  const ready = useRef(false)
  const revision = useRef(0)
  const stopWaiting = useRef<(() => void) | null>(null)
  const news = useRef(onNews)
  news.current = onNews
  const latest = (): HtmlShapeHooks => hooks.current!
  const { picking, picked, goes, drawings, regions, regionView } = latest()

  const send = (order: PageOrder) => {
    if (ready.current) bridge.current?.send(order)
  }

  const sendLinkMarks = () => {
    const held = mirror.current
    if (held === null) return
    send({ kind: "link-marks", marks: held.targets().map((target) => (target === undefined ? null : markOf(latest().goes(target)))) })
  }

  const dispatch = (event: Event) => frame.current?.dispatchEvent(event)

  const onEvent = (event: PageEvent) => {
    const element = frame.current
    const held = mirror.current
    if (element === null || held === null) return
    if (event.kind === "ready") {
      if (event.nonce !== nonce || ready.current) return
      ready.current = true
      send({ kind: "drawings", hits: latest().drawings })
      stopWaiting.current?.()
      stopWaiting.current = null
      revision.current += 1
      bridge.current?.send(pageOrder(html, revision.current, latest().picking, latest().picked ?? null, latest().passwords))
      send({ kind: "regions", regions: latest().regions, view: latest().regionView })
      if (held.watched().length > 0) bridge.current?.send({ kind: "watch", selectors: held.watched() })
      return
    }
    if (!ready.current) return
    const view = element.ownerDocument.defaultView
    if (view === null) return
    switch (event.kind) {
      case "editing":
        latest().onEditing(event.active)
        return
      case "submit":
        latest().onSubmit(html, event.form, event.fields)
        return
      case "button":
        latest().onButton(html, event.element)
        return
      case "edit-started": {
        const pending = editingRequests.current.get(event.request)
        if (pending !== undefined) { editingRequests.current.delete(event.request); pending.stop(); pending.answer(event.started) }
        return
      }
      case "edited": {
        const edit = { element: event.element, before: event.before, after: event.after }
        void latest().onEdit(edit, html).then(committed => send({ kind: "edit-result", request: event.request, committed }), error => {
          send({ kind: "edit-result", request: event.request, committed: false })
          news.current(nonce, { kind: "broken", reason: error instanceof Error ? error.message : "The label edit failed." })
        })
        return
      }
      case "region-scrolled": {
        const pending = scrolls.current.get(event.request)
        if (pending !== undefined) {
          scrolls.current.delete(event.request)
          pending.stop()
          pending.answer(event.dx)
        }
        return
      }
      case "anchor-pick": {
        const pending = picks.current.get(event.request)
        if (pending !== undefined) {
          picks.current.delete(event.request)
          pending.stop()
          pending.answer(event.pick)
        }
        return
      }
      case "height":
        if (!latest().frames.visible(element)) return
        if (event.px > 0) news.current(nonce, { kind: "height", px: event.px })
        return
      case "boxes":
        if (!latest().frames.visible(element)) return
        held.boxes(event.boxes)
        news.current(nonce, { kind: "frame", frame: held.frame })
        return
      case "links":
        held.links(event.links.map(targetOf))
        sendLinkMarks()
        news.current(nonce, { kind: "frame", frame: held.frame })
        return
      case "diagrams": {
        const asked = revision.current
        if (event.revision !== asked) return
        const { diagrams } = latest()
        void Promise.all(event.sources.map((source, index) => diagrams.draw(`page-${title}-${index}`, source))).then((drawn) => {
          if (revision.current === asked) send({ kind: "diagrams", revision: asked, drawn: drawn.map(drawnOf) })
        })
        return
      }
      case "broken":
        news.current(nonce, { kind: "broken", reason: event.reason })
        return
      case "wheel": {
        const at = clientOf(element, event.at)
        dispatch(new view.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: event.dx, deltaY: event.dy, deltaMode: event.mode, clientX: at.x, clientY: at.y, ctrlKey: event.zoom }))
        return
      }
      case "pinch": {
        const at = clientOf(element, event.at)
        dispatch(new view.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 0, deltaY: pinchWheelDeltaY(event.ratio), deltaMode: 0, clientX: at.x, clientY: at.y, ctrlKey: true }))
        return
      }
      case "pointer": {
        const at = clientOf(element, event.at)
        dispatch(new view.PointerEvent(event.type, { bubbles: true, cancelable: true, composed: true, pointerId: event.id, pointerType: event.pointer, isPrimary: true, button: 0, buttons: event.type === "pointerup" || event.type === "pointercancel" ? 0 : 1, clientX: at.x, clientY: at.y, ...modifiersOf(event.keys) }))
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
          send({ kind: "clear-selection" })
          element.blur()
          element.parentElement?.closest<HTMLElement | SVGElement>("[tabindex]")?.focus({ preventScroll: true })
        }
        dispatch(new view.KeyboardEvent(event.type, { bubbles: true, cancelable: true, key: event.key, code: event.code, repeat: event.repeat, ...modifiersOf(event.keys) }))
        return
    }
  }

  const close = () => {
    for (const pending of editingRequests.current.values()) { pending.stop(); pending.answer(false) }
    editingRequests.current.clear()
    latest().onEditing(false)
    for (const pending of scrolls.current.values()) { pending.stop(); pending.answer(pending.dx) }
    scrolls.current.clear()
    for (const pending of picks.current.values()) {
      pending.stop()
      pending.answer(null)
    }
    picks.current.clear()
    stopWaiting.current?.()
    stopWaiting.current = null
    bridge.current?.close()
    bridge.current = null
    ready.current = false
  }

  const onLoad = () => {
    close()
    const element = frame.current
    if (element === null) return
    const held = mirror.current ?? pageMirrorOf((selectors) => send({ kind: "watch", selectors }), at => {
      if (!ready.current) return Promise.resolve(null)
      const request = ++nextPick.current
      return new Promise(answer => {
        const stop = latest().frames.wait(PAGE_READY_MS, () => {
          picks.current.delete(request)
          answer(null)
        })
        picks.current.set(request, { answer, stop })
        send({ kind: "anchor-at", request, at })
      })
    }, (at, dx) => {
      if (!ready.current) return Promise.resolve(dx)
      const request = ++nextPick.current
      return new Promise(answer => {
        const stop = latest().frames.wait(PAGE_READY_MS, () => { scrolls.current.delete(request); answer(dx) })
        scrolls.current.set(request, { answer, stop, dx })
        send({ kind: "region-scroll", request, at, dx })
      })
    }, at => {
      if (!ready.current) return Promise.resolve(false)
      const request = ++nextPick.current
      return new Promise(answer => {
        const stop = latest().frames.wait(PAGE_READY_MS, () => { editingRequests.current.delete(request); answer(false) })
        editingRequests.current.set(request, { answer, stop })
        send({ kind: "edit-at", request, at })
      })
    })
    mirror.current = held
    try {
      bridge.current = openPageBridge(element, latest().frames, onEvent)
    } catch {
      news.current(nonce, { kind: "left" })
      return
    }
    stopWaiting.current = latest().frames.wait(PAGE_READY_MS, () => {
      stopWaiting.current = null
      if (ready.current) return
      close()
      news.current(nonce, { kind: "left" })
    })
  }

  useEffect(() => {
    send({ kind: "marks", picking, picked: picked ?? null })
  }, [picking, picked])
  useEffect(() => {
    sendLinkMarks()
  }, [goes])
  useEffect(() => {
    send({ kind: "drawings", hits: drawings })
  }, [drawings])
  useEffect(() => {
    send({ kind: "regions", regions, view: regionView })
  }, [regions, regionView])
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return
    const observer = new MutationObserver(() => send({ kind: "tokens", tokens: tokens() }))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-appearance"] })
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const element = frame.current
    if (element === null) return
    const owner = element.ownerDocument
    const elsewhere = (event: Event) => {
      if (event.target !== frame.current) send({ kind: "clear-selection" })
    }
    owner.addEventListener("pointerdown", elsewhere, true)
    return () => owner.removeEventListener("pointerdown", elsewhere, true)
  }, [])
  useEffect(() => () => {
    close()
    news.current(nonce, { kind: "frame", frame: undefined })
  }, [])

  const live = shown && latest().live
  return <iframe ref={frame} title={frameTitle} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={shell} onLoad={onLoad} tabIndex={-1}
    aria-hidden={shown ? undefined : true}
    className={`${live ? "pointer-events-auto" : "pointer-events-none"} ${shown ? "" : "invisible "}absolute inset-0 h-full w-full border-0 bg-transparent`} />
}
