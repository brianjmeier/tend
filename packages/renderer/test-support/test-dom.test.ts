
import "./test-dom"
import { setCoarsePointer, setScreenWidth } from "./test-dom"

import { describe, expect, test } from "bun:test"

const failureMessage = (assertion: () => void): string => {
  try {
    assertion()
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  throw new Error("the assertion was expected to fail")
}

describe("a failing matcher's picture of a DOM node", () => {
  test("an element prints as its opening tag, not its object graph, and in the time of a poll", () => {
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    dialog.setAttribute("aria-label", "Spawn a distinct child")
    dialog.textContent = "fields"
    document.body.appendChild(dialog)
    try {
      const started = performance.now()
      const message = failureMessage(() => expect(dialog).toBeNull())
      expect(performance.now() - started).toBeLessThan(200)
      expect(message).toContain('<div role="dialog" aria-label="Spawn a distinct child">')
      expect(message.length).toBeLessThan(400)
    } finally {
      dialog.remove()
    }
  })

  test("a text node prints its words, a document its name", () => {
    const text = document.createTextNode("This chunk key already belongs to a different brief or caller.")
    expect(failureMessage(() => expect(text).toBeNull())).toContain('#text "This chunk key already belongs to a different brief or caller."')
    expect(failureMessage(() => expect(document).toBeNull())).toContain("#document")
  })

  test("a long attribute value is cut, so the line stays one line", () => {
    const element = document.createElement("p")
    element.setAttribute("data-note", "x".repeat(500))
    const message = failureMessage(() => expect(element).toBeNull())
    expect(message.length).toBeLessThan(400)
    expect(message).toContain("…")
  })
})

test("setScreenWidth acts on the global window the kit reads", () => {
  setScreenWidth(390)
  expect(globalThis.window.matchMedia("(max-width: 500px)").matches).toBe(true)
  setScreenWidth(1440)
  expect(globalThis.window.matchMedia("(max-width: 500px)").matches).toBe(false)
  expect(Reflect.get(globalThis, "window")).toBe(window)
})

test("a coarse pointer is off until a test turns it on, whatever the screen's width", () => {
  expect(window.matchMedia("(pointer: coarse)").matches).toBe(false)
  setCoarsePointer(true)
  try {
    expect(window.matchMedia("(pointer: coarse)").matches).toBe(true)
    setScreenWidth(820)
    expect(window.matchMedia("(pointer: coarse)").matches).toBe(true)
  } finally {
    setCoarsePointer(false)
    setScreenWidth(1440)
  }
  expect(window.matchMedia("(pointer: coarse)").matches).toBe(false)
})
