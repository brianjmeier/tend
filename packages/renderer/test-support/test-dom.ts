import { Window } from "happy-dom"
import { fireEvent } from "@testing-library/dom"

/* One window per process: a suite that stands its own bootstrap up (an
   example's copy of this file, a preload) must find this one, and this one
   must find theirs — `setScreenWidth` acts on the window the kit reads, so
   two windows would leave the phone and tablet assertions talking to a
   window nobody renders in. */
const testWindow =
  (Reflect.get(globalThis, "window") as unknown as Window | undefined) ??
  new Window({ url: "http://localhost" })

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
   `setScreenWidth(820)` the tablet — and a height with it (`setScreenWidth(834, 1194)`) turns it portrait. A fresh function per call, so screen.ts
   re-reads its lists. */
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

/* A coarse pointer (a finger's screen) is off unless a test turns it on
   with `setCoarsePointer(true)`, and back off after. */
let coarsePointer = false
export const setCoarsePointer = (coarse: boolean): void => {
  coarsePointer = coarse
}

export const setScreenWidth = (width: number, height = 900): void => {
  const matchMedia = (query: string): MediaQueryList => {
    if (/\(pointer:\s*coarse\)/.test(query)) return list(query, coarsePointer)
    const max = /\(max-width:\s*(\d+)px\)/.exec(query)
    const min = /\(min-width:\s*(\d+)px\)/.exec(query)
    /* The frame's turn: the two iPads are one width rule apart and one
       orientation apart, so a test that asks for 834×1194 gets a portrait
       answer here (DK-06). */
    if (query.includes("orientation")) return list(query, query.includes("portrait") ? height > width : height <= width)
    /* Width queries answer for the screen; anything else (reduced motion)
       stays off. */
    return list(query, (max !== null || min !== null) && (max === null || width <= Number(max[1])) && (min === null || width >= Number(min[1])))
  }
  Reflect.set(testWindow, "matchMedia", matchMedia)
}
setScreenWidth(1440)

/* What a failing matcher prints for a node. bun:test inspects the received
   value to build its message; a happy-dom node's own graph (parent →
   document → window → every listener) runs to hundreds of megabytes and
   takes seconds — synchronously, so nothing else runs. Inside `waitFor`
   every poll before the DOM settles is such a failure, and one poll
   already exhausts the test's timeout. Bun honours the same hook Node's
   util.inspect does, so a node prints as its opening tag (an element), its
   words (text) or its name (a document), and the message fits a line. */
const INSPECT_LIMIT = 160
const cut = (text: string): string => (text.length > INSPECT_LIMIT ? `${text.slice(0, INSPECT_LIMIT)}…` : text)
const describeNode = (node: Node): string => {
  if (node.nodeType === node.ELEMENT_NODE) {
    const element = node as Element
    const attributes = Array.from(element.attributes, (attribute) => ` ${attribute.name}="${attribute.value}"`).join("")
    return cut(`<${element.tagName.toLowerCase()}${attributes}>`)
  }
  if (node.nodeType === node.TEXT_NODE) return cut(`#text ${JSON.stringify(node.textContent ?? "")}`)
  return node.nodeName
}
Object.defineProperty(testWindow.Node.prototype, Symbol.for("nodejs.util.inspect.custom"), {
  configurable: true,
  value: function (this: Node) {
    return describeNode(this)
  },
})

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
  /* CodeMirror measures against `elt instanceof Window` when it reads
     coordinates; without the constructor here `coordsAtPos` throws
     `Window is not defined` and every geometry read in an editor test dies. */
  Window: testWindow.constructor,
  /* Base UI's positioning (floating-ui) reads `getComputedStyle`,
     `ResizeObserver` and the animation-frame pair bare, and its triggers
     read `PointerEvent`; they must come from the window the test draws on,
     as the element constructors above do. */
  ResizeObserver: testWindow.ResizeObserver,
  MutationObserver: testWindow.MutationObserver,
  PointerEvent: testWindow.PointerEvent,
  getComputedStyle: testWindow.getComputedStyle,
  requestAnimationFrame: testWindow.requestAnimationFrame,
  cancelAnimationFrame: testWindow.cancelAnimationFrame,
})

/* NOT handed across: `Event` and its subclasses. The two worlds cannot share
   the global — a happy-dom Event is refused by Node's own `EventTarget`
   (`phone-connection.test.ts` dispatches on one), and a Node Event is
   refused by happy-dom's. A test that must build an event by hand — a drag,
   which carries a DataTransfer and pointer coordinates the library's helpers
   do not — takes the constructor from the window it will dispatch on. */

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

export const openMenu = (trigger: Element): void => {
  fireEvent.pointerDown(trigger, { pointerType: "mouse", button: 0 })
  fireEvent.mouseDown(trigger, { button: 0 })
}
