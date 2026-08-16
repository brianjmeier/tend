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

Object.assign(globalThis, {
  CSSStyleSheet: cssStyleSheet,
  document: testWindow.document,
  window: testWindow,
  navigator: testWindow.navigator,
  HTMLElement: testWindow.HTMLElement,
  HTMLInputElement: testWindow.HTMLInputElement,
  Node: testWindow.Node,
  FormData: testWindow.FormData,
})
