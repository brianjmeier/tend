/**
 * The DOM a view test draws in — Brian's copy of the renderer's
 * `test-support/test-dom.ts` (§9 deal: copy it, own it). The lib is reached
 * through each context's `lib` link, and a `../../..` import from a linked
 * path does not resolve under the examples type-check, so the tests here
 * stand their own happy-dom up rather than reach out of the setup.
 *
 * A 1440 desktop unless a test says otherwise: `setScreenWidth(390)` is the
 * phone, `setScreenWidth(820)` the tablet — a fresh function per call so the
 * kit's screen hook re-reads its lists.
 */

import { Window } from "happy-dom"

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

export const setScreenWidth = (width: number): void => {
  const matchMedia = (query: string): MediaQueryList => {
    const max = /\(max-width:\s*(\d+)px\)/.exec(query)
    const min = /\(min-width:\s*(\d+)px\)/.exec(query)
    /* Width queries answer for the screen; anything else (reduced motion,
       a coarse pointer) stays off. */
    const matches = (max !== null || min !== null) && (max === null || width <= Number(max[1])) && (min === null || width >= Number(min[1]))
    return {
      matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    } as unknown as MediaQueryList
  }
  Reflect.set(testWindow, "matchMedia", matchMedia)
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
  ResizeObserver: held.ResizeObserver,
  Range: held.Range,
  requestAnimationFrame: held.requestAnimationFrame,
  cancelAnimationFrame: held.cancelAnimationFrame,
  getComputedStyle: held.getComputedStyle,
})
