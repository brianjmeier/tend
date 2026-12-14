import { expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { Window } from "happy-dom"
import { connectDemo } from "./demo.js"

const page = await readFile(new URL("./index.html", import.meta.url), "utf8")

function previews(width) {
  const browser = new Window({ width, settings: { disableJavaScriptEvaluation: true, disableJavaScriptFileLoading: true, disableCSSFileLoading: true } })
  browser.document.body.innerHTML = page.slice(page.indexOf("<main"), page.indexOf("</main>") + 7)
  return [...browser.document.querySelectorAll("[data-scene]")]
}

for (const width of [390, 820, 1440]) {
  test(`previews at ${width}px ignore taps and leave page scrolling alone until explicitly opened`, () => {
    const scenes = previews(width)
    expect(scenes.length).toBe(5)
    for (const scene of scenes) {
      const frame = scene.querySelector("iframe")
      const dialog = scene.querySelector("dialog")
      expect(dialog.hasAttribute("inert")).toBe(true)
      const sent = []
      connectDemo(scene, () => {}, (message) => sent.push(message))
      const wheel = new scene.ownerDocument.defaultView.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 160 })
      scene.dispatchEvent(wheel)
      scene.click()
      expect(wheel.defaultPrevented).toBe(false)
      expect(dialog.open).toBe(false)
      expect(sent).toEqual([])
      scene.closest("section").querySelector("[data-try]").click()
      expect(dialog.open).toBe(true)
      expect(dialog.hasAttribute("inert")).toBe(false)
      expect(sent[0]).toEqual({ play: true })
      dialog.querySelector("[data-done]").click()
      expect(dialog.open).toBe(false)
      expect(dialog.hasAttribute("inert")).toBe(true)
      expect(scene.querySelector("iframe")).toBe(frame)
    }
  })
}

test("the garden can open Comments directly and cancelling restores the passive preview", () => {
  const scene = previews(390)[0]
  const sent = []
  const open = connectDemo(scene, () => {}, (message) => sent.push(message))
  open({ comments: true })
  const dialog = scene.querySelector("dialog")
  expect(dialog.open).toBe(true)
  expect(sent).toEqual([{ play: true }, { comments: true }])
  dialog.close()
  expect(dialog.hasAttribute("inert")).toBe(true)
  expect(dialog.open).toBe(false)
})
