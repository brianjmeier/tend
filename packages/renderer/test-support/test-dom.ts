import { Window } from "happy-dom"

const testWindow = new Window({ url: "http://localhost" })

class TestCSSStyleSheet {
  replaceSync(_css: string) {}
}

const cssStyleSheet =
  Reflect.get(testWindow, "CSSStyleSheet") ?? TestCSSStyleSheet
if (Reflect.get(testWindow.document, "adoptedStyleSheets") === undefined) {
  Reflect.set(testWindow.document, "adoptedStyleSheets", [])
}

/* The screen a test draws on (screen.ts reads matchMedia): a 1440 desktop
   unless a test says otherwise — `setScreenWidth(390)` is the phone,
   `setScreenWidth(820)` the tablet. A fresh function per call, so screen.ts
   re-reads its lists. */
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
  /* `instanceof Element` is how the kit narrows an event's target (a
     dismiss reads the press's target before it closes); without the
     constructor here the narrowing throws inside the listener and the
     press is swallowed. */
  Element: testWindow.Element,
  HTMLElement: testWindow.HTMLElement,
  HTMLInputElement: testWindow.HTMLInputElement,
  Node: testWindow.Node,
  FormData: testWindow.FormData,
})

/** Override browser geometry for one test and restore the original descriptors. */
export const overrideWindowDimensions = (width: number, height: number): (() => void) => {
  const dimensions = ["innerWidth", "innerHeight"] as const
  const previous = dimensions.map((key) => Object.getOwnPropertyDescriptor(window, key))
  Object.defineProperties(window, {
    innerWidth: { configurable: true, writable: true, value: width },
    innerHeight: { configurable: true, writable: true, value: height },
  })
  return () => {
    for (const [index, key] of dimensions.entries()) {
      const descriptor = previous[index]
      if (descriptor === undefined) Reflect.deleteProperty(window, key)
      else Object.defineProperty(window, key, descriptor)
    }
  }
}
