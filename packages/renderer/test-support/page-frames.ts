import { Window as HappyWindow } from "happy-dom"

import type { PageFrames } from "../src/boards/page-bridge"
import { wheelsAsInBrowsers } from "./test-dom"

export type PagePoint = { readonly x: number; readonly y: number }

export type PageLayout = {
  readonly elementAt: (doc: Document, at: PagePoint) => Element | null
  readonly height: number
} & ({ readonly bounds?: never } | { readonly bounds: (element: Element) => { readonly x: number; readonly y: number; readonly w: number; readonly h: number } })

export type PageKeys = { readonly metaKey?: boolean; readonly ctrlKey?: boolean; readonly shiftKey?: boolean; readonly altKey?: boolean }

export type BridgedPage = {
  readonly frame: HTMLIFrameElement
  readonly doc: Document
  readonly report: (height: number) => void
  readonly wheel: (input: { readonly at: PagePoint; readonly dx: number; readonly dy: number; readonly ctrlKey?: boolean }) => void
  readonly press: (at: PagePoint, input?: { readonly to?: PagePoint; readonly pointerType?: string; readonly keys?: PageKeys; readonly clicks?: number }) => void
  readonly hover: (at: PagePoint | null) => void
  readonly key: (key: string, keys?: PageKeys) => void
  readonly forge: (event: Event) => void
  readonly submit: (formId: string) => boolean
  readonly click: (selector: string) => boolean
  readonly enter: (selector: string, composing?: boolean) => boolean
  readonly say: (message: unknown) => void
  readonly handOff: (from: "board" | "page", port: MessagePort) => void
  readonly gesture: (type: "gesturestart" | "gesturechange", scale: number, at: PagePoint) => void
  readonly post: (data: unknown) => void
}

type PageWindow = Window & typeof globalThis

const trusted = <T extends Event>(event: T): T => {
  Object.defineProperty(event, "isTrusted", { value: true })
  return event
}

const screenOf = (frame: HTMLIFrameElement) => {
  const layer = frame.closest<HTMLElement>("[data-page-frame]")
  const read = (name: "left" | "top" | "width") => Number.parseFloat(layer?.style[name] ?? "") || 0
  return { left: read("left"), top: read("top"), width: read("width") }
}

export const bridgedPages = (layout: PageLayout) => {
  const pages: BridgedPage[] = []
  let clock = 0
  let serial = 0
  let strayNext = false
  const waiting: { readonly at: number; readonly then: () => void }[] = []
  const parent = { name: "the board" }
  const frames: PageFrames = {
    visible: () => true,
    paint: () => true,
    nonce: () => `nonce-${(serial += 1)}`,
    wait: (ms, then) => {
      const entry = { at: clock + ms, then }
      waiting.push(entry)
      return () => {
        const at = waiting.indexOf(entry)
        if (at >= 0) waiting.splice(at, 1)
      }
    },
    open: (frame, port) => {
      if (strayNext) {
        strayNext = false
        return
      }
      const win = new HappyWindow({ url: "http://page.test/", settings: { disableJavaScriptEvaluation: true } }) as unknown as PageWindow
      const shell = frame.getAttribute("srcdoc") ?? ""
      wheelsAsInBrowsers(win)
      win.document.write(shell)
      const doc = win.document as unknown as Document
      const root = doc.documentElement
      let height = layout.height
      const observers: (() => void)[] = []
      const measure = win.Element.prototype.getBoundingClientRect
      win.Element.prototype.getBoundingClientRect = function (this: Element) {
        const rect = measure.call(this)
        if (this.ownerDocument !== doc) return rect
        if (layout.bounds !== undefined && this !== root) {
          const box = layout.bounds(this)
          return { ...rect, x: box.x, y: box.y, left: box.x, top: box.y, right: box.x + box.w, bottom: box.y + box.h, width: box.w, height: box.h, toJSON: () => box } as DOMRect
        }
        return this === root ? ({ ...rect, height, bottom: height, toJSON: () => ({}) } as DOMRect) : rect
      }
      const pointAt = win.Document.prototype.elementFromPoint
      win.Document.prototype.elementFromPoint = function (this: Document, x: number, y: number) {
        if (this !== doc) return pointAt.call(this, x, y)
        return layout.elementAt(this, { x, y })
      }
      Object.assign(win, {
        MessagePort,
        ResizeObserver: class {
          constructor(callback: () => void) {
            observers.push(callback)
          }
          observe() {}
          disconnect() {}
        },
      })
      Object.defineProperty(frame, "clientWidth", { configurable: true, get: () => screenOf(frame).width })
      frame.getBoundingClientRect = () => {
        const now = screenOf(frame)
        return { x: now.left, y: now.top, left: now.left, top: now.top, width: now.width, height: 0, right: now.left + now.width, bottom: now.top, toJSON: () => ({}) } as DOMRect
      }
      const script = doc.querySelector("script[data-tend-own]")?.textContent ?? ""
      Object.defineProperty(win, "parent", { configurable: true, value: parent })
      new Function("window", script)(win)
      win.dispatchEvent(new win.MessageEvent("message", { data: { kind: "tend-page-port" }, ports: [port as never], source: parent as never }))
      const targetAt = (at: PagePoint): EventTarget => layout.elementAt(doc, at) ?? doc.body
      const pointer = (type: string, at: PagePoint, pointerType: string, buttons: number, keys: PageKeys) =>
        targetAt(at).dispatchEvent(trusted(new win.PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType, isPrimary: true, button: 0, buttons, clientX: at.x, clientY: at.y, ...keys }) as unknown as Event))
      pages.push({
        frame,
        doc,
        report: (next) => {
          height = next
          for (const observer of observers) observer()
        },
        wheel: ({ at, dx, dy, ctrlKey = false }) => {
          targetAt(at).dispatchEvent(trusted(new win.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: dx, deltaY: dy, deltaMode: 0, clientX: at.x, clientY: at.y, ctrlKey }) as unknown as Event))
        },
        press: (at, { to = at, pointerType = "mouse", keys = {}, clicks = 1 } = {}) => {
          pointer("pointerdown", at, pointerType, 1, keys)
          if (to.x !== at.x || to.y !== at.y) pointer("pointermove", to, pointerType, 1, keys)
          pointer("pointerup", to, pointerType, 0, keys)
          targetAt(to).dispatchEvent(trusted(new win.MouseEvent("click", { bubbles: true, cancelable: true, detail: clicks, clientX: to.x, clientY: to.y, ...keys }) as unknown as Event))
          if (clicks === 2) targetAt(to).dispatchEvent(trusted(new win.MouseEvent("dblclick", { bubbles: true, cancelable: true, detail: 2, clientX: to.x, clientY: to.y, ...keys }) as unknown as Event))
        },
        hover: (at) => {
          if (at === null) {
            doc.body.dispatchEvent(trusted(new win.PointerEvent("pointerout", { bubbles: true, relatedTarget: null, pointerType: "mouse" }) as unknown as Event))
            return
          }
          pointer("pointermove", at, "mouse", 0, {})
        },
        key: (key, keys = {}) => {
          const target = (doc.activeElement ?? doc.body) as EventTarget
          target.dispatchEvent(trusted(new win.KeyboardEvent("keydown", { bubbles: true, cancelable: true, key, ...keys }) as unknown as Event))
          target.dispatchEvent(trusted(new win.KeyboardEvent("keyup", { bubbles: true, cancelable: true, key, ...keys }) as unknown as Event))
        },
        forge: (event) => doc.body.dispatchEvent(event),
        click: (selector) => doc.querySelector(selector)!.dispatchEvent(trusted(new win.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }) as unknown as Event)),
        enter: (selector, composing = false) => doc.querySelector(selector)!.dispatchEvent(trusted(new win.KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter", isComposing: composing }) as unknown as Event)),
        submit: (formId) => doc.getElementById(formId)!.dispatchEvent(trusted(new win.Event("submit", { bubbles: true, cancelable: true }) as unknown as Event)),
        say: (message) => port.postMessage(message),
        handOff: (from, handed) => win.dispatchEvent(new win.MessageEvent("message", { data: { kind: "tend-page-port" }, ports: [handed as never], source: (from === "board" ? parent : win) as never })),
        gesture: (type, scale, at) => {
          const event = trusted(new win.Event(type, { bubbles: true, cancelable: true }) as unknown as Event)
          Object.defineProperties(event, { scale: { value: scale }, clientX: { value: at.x }, clientY: { value: at.y } })
          doc.body.dispatchEvent(event)
        },
        post: (data) => frame.ownerDocument.defaultView?.postMessage(data, "*"),
      })
    },
    now: () => clock,
  }
  return {
    frames,
    pages,
    latest: (): BridgedPage => {
      const page = pages.at(-1)
      if (page === undefined) throw new Error("No page frame was opened.")
      return page
    },
    tick: (ms: number) => {
      clock += ms
      for (const entry of waiting.filter((held) => held.at <= clock)) {
        waiting.splice(waiting.indexOf(entry), 1)
        entry.then()
      }
    },
    strayNext: () => {
      strayNext = true
    },
  }
}
