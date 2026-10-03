import { Window } from "happy-dom"

if (!("window" in globalThis)) {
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
}
