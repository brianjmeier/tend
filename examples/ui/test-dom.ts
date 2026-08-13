/* The shared components' tests render into a real DOM, installed before the
   testing library is imported — the same one-line setup each context carries. */
import { Window } from "happy-dom"

const testWindow = new Window({ url: "http://localhost" })

Object.assign(globalThis, {
  document: testWindow.document,
  window: testWindow,
  navigator: testWindow.navigator,
  HTMLElement: testWindow.HTMLElement,
  HTMLInputElement: testWindow.HTMLInputElement,
  Node: testWindow.Node,
  FormData: testWindow.FormData,
})
