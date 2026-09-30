import { Window } from "happy-dom"

// A copied station can bootstrap alone. In a combined suite, preserve the DOM
// already held by React's test helpers and the renderer's screen controls.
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
