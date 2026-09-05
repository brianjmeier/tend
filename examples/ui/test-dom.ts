/* The shared components' tests render into a real DOM, installed before the
   testing library is imported — the same one-line setup each context carries.
   One DOM per process: when another suite's bootstrap already stands (the
   renderer's `packages/renderer/test-support/test-dom.ts`, which `bun test ui/` also runs), this one
   renders into it rather than replacing `window` under the screen stub. */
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
