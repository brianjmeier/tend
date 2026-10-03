
import { Window } from "happy-dom"
import { fireEvent } from "@testing-library/dom"
import { act } from "@testing-library/react"

const testWindow =
  (Reflect.get(globalThis, "window") as unknown as Window | undefined) ??
  new Window({ url: "http://localhost" })

class TestCSSStyleSheet {
  replaceSync(_css: string) {}
}

const cssStyleSheet = Reflect.get(testWindow, "CSSStyleSheet") ?? TestCSSStyleSheet
if (Reflect.get(testWindow.document, "adoptedStyleSheets") === undefined) {
  Reflect.set(testWindow.document, "adoptedStyleSheets", [])
}

const list = (query: string, matches: boolean): MediaQueryList =>
  ({
    matches,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList

let screenBox = { width: 1440, height: 900 }
const watching = new Set<{ readonly announce: ResizeObserverCallback; readonly self: ResizeObserver }>()
const tellOne = (watcher: { readonly announce: ResizeObserverCallback; readonly self: ResizeObserver }): void => {
  watcher.announce([{ contentRect: { ...screenBox } } as ResizeObserverEntry], watcher.self)
}
class ScreenSizedResizeObserver {
  private readonly watcher: { readonly announce: ResizeObserverCallback; readonly self: ResizeObserver }
  constructor(announce: ResizeObserverCallback) {
    this.watcher = { announce, self: this as unknown as ResizeObserver }
  }
  observe(): void {
    watching.add(this.watcher)
    tellOne(this.watcher)
  }
  unobserve(): void {
    watching.delete(this.watcher)
  }
  disconnect(): void {
    watching.delete(this.watcher)
  }
}

export const openMenu = (trigger: Element): void => {
  const real = globalThis.requestAnimationFrame
  const inline = ((callback: FrameRequestCallback): number => {
    callback(0)
    return 0
  }) as typeof globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = inline
  try {
    act(() => {
      fireEvent.pointerDown(trigger, { pointerType: "mouse", button: 0 })
      fireEvent.mouseDown(trigger, { button: 0 })
    })
  } finally {
    globalThis.requestAnimationFrame = real
  }
}

export const setScreenWidth = (width: number, height = 900): void => {
  const matchMedia = (query: string): MediaQueryList => {
    const max = /\(max-width:\s*(\d+)px\)/.exec(query)
    const min = /\(min-width:\s*(\d+)px\)/.exec(query)
    if (query.includes("orientation")) return list(query, query.includes("portrait") ? height > width : height <= width)
    return list(query, (max !== null || min !== null) && (max === null || width <= Number(max[1])) && (min === null || width >= Number(min[1])))
  }
  Reflect.set(testWindow, "matchMedia", matchMedia)
  if (screenBox.width === width && screenBox.height === height) return
  screenBox = { width, height }
  for (const watcher of watching) tellOne(watcher)
}
setScreenWidth(1440)

Object.assign(globalThis, {
  CSSStyleSheet: cssStyleSheet,
  document: testWindow.document,
  window: testWindow,
  navigator: testWindow.navigator,
  Element: testWindow.Element,
  HTMLElement: testWindow.HTMLElement,
  HTMLInputElement: testWindow.HTMLInputElement,
  Node: testWindow.Node,
  FormData: testWindow.FormData,
})

const held = window as unknown as Record<string, unknown>
Object.assign(globalThis, {
  MutationObserver: held.MutationObserver,
  ResizeObserver: ScreenSizedResizeObserver,
  Range: held.Range,
  requestAnimationFrame: held.requestAnimationFrame,
  cancelAnimationFrame: held.cancelAnimationFrame,
  getComputedStyle: held.getComputedStyle,
})
