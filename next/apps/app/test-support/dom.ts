import { Window } from "happy-dom"

if (Reflect.get(globalThis, "document") === undefined) {
  const window = new Window({ url: "http://localhost" })
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    MutationObserver: window.MutationObserver,
    getComputedStyle: window.getComputedStyle.bind(window),
  })
}

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
