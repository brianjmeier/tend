/**
 * The DOM a view test draws in — a copy of the renderer's
 * `test-support/test-dom.ts` (§9 deal: copy it, own it). It lives beside the
 * setup's tests rather than in `lib/`: nothing a context bundles needs it,
 * and the process-wide DOM it stands up is a test's to own. A `../../..`
 * import from a context's linked `lib` path does not resolve under the
 * examples type-check, so the tests here stand their own happy-dom up rather
 * than reach out of the setup.
 *
 * A 1440 desktop unless a test says otherwise: `setScreenWidth(390)` is the
 * phone, `setScreenWidth(820)` the tablet — and a height with it (`setScreenWidth(834, 1194)`) turns it portrait — a fresh function per call so the
 * kit's screen hook re-reads its lists.
 */

import { Window } from "happy-dom"
import { fireEvent } from "@testing-library/dom"
import { act } from "@testing-library/react"

/* One window per process: the renderer's bootstrap and this copy each
   reuse whichever stood first, so `setScreenWidth` always acts on the
   window the kit reads (a preload plus this copy used to leave two). */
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

/* The screen these tests are standing on, and everyone watching a box.

   happy-dom lays nothing out, so its own `ResizeObserver` registers and then
   never fires — which used to be harmless and is not any more: `RegionRow`
   measures its own box to decide which way its regions stand (DK-11), and a
   row that is never told its size would silently take the default in every
   desk test. A desk fills its screen, so the screen IS the box here: this
   observer reports the current one when something starts watching, as a
   real one does, and again whenever `setScreenWidth` changes it. */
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
    /* The frame's turn: the two iPads are one width rule apart and one
       orientation apart, so a test that asks for 834×1194 gets a portrait
       answer here (DK-06). */
    if (query.includes("orientation")) return list(query, query.includes("portrait") ? height > width : height <= width)
    /* Width queries answer for the screen; anything else (reduced motion,
       a coarse pointer) stays off. */
    return list(query, (max !== null || min !== null) && (max === null || width <= Number(max[1])) && (min === null || width >= Number(min[1])))
  }
  Reflect.set(testWindow, "matchMedia", matchMedia)
  /* Only a real change is announced. A browser does not report a resize
     that did not happen, and the `afterEach(setScreenWidth(1440))` that
     most tests end on would otherwise push a React update through every
     mounted row after the test was over. */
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
  /* `instanceof Element` is how the kit narrows an event's target (the
     dismissal contract in use-dismiss.ts, among others). Without it here
     that check throws inside a listener and the behaviour it guards simply
     never happens — silently, and only under this harness. The renderer's
     copy has carried this line for the same reason. */
  Element: testWindow.Element,
  HTMLElement: testWindow.HTMLElement,
  HTMLInputElement: testWindow.HTMLInputElement,
  Node: testWindow.Node,
  FormData: testWindow.FormData,
})

/* What the kit's editor and rows reach for on the window. */
const held = window as unknown as Record<string, unknown>
Object.assign(globalThis, {
  MutationObserver: held.MutationObserver,
  ResizeObserver: ScreenSizedResizeObserver,
  Range: held.Range,
  requestAnimationFrame: held.requestAnimationFrame,
  cancelAnimationFrame: held.cancelAnimationFrame,
  getComputedStyle: held.getComputedStyle,
})
