import "./test-dom"

import { afterEach, expect, test } from "bun:test"

import { installPhonePageViewport } from "./phone-page-viewport"

afterEach(() => {
  document.body.replaceChildren()
})

test("the phone page refuses Safari page gestures and follows the layout viewport width", () => {
  const root = document.createElement("div")
  document.body.append(root)
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 390 })
  const viewport = new window.EventTarget() as VisualViewport
  const stop = installPhonePageViewport(root, document, viewport)

  expect(root.style.getPropertyValue("--phone-layout-width")).toBe("390px")
  const gesture = new window.Event("gesturestart", { cancelable: true })
  document.dispatchEvent(gesture)
  expect(gesture.defaultPrevented).toBe(true)

  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 375 })
  viewport.dispatchEvent(new window.Event("resize"))
  expect(root.style.getPropertyValue("--phone-layout-width")).toBe("375px")

  stop()
  const released = new window.Event("gesturestart", { cancelable: true })
  document.dispatchEvent(released)
  expect(released.defaultPrevented).toBe(false)
  expect(root.style.getPropertyValue("--phone-layout-width")).toBe("")
})
