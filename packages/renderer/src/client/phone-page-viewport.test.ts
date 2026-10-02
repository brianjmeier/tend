import "../../test-support/test-dom"

import { expect, test } from "bun:test"
import { androidSystemBars, installPhonePageViewport, type SystemBarInsets } from "./phone-page-viewport"

const pageAt = (width: number) => {
  const page = document.implementation.createHTMLDocument()
  const root = page.createElement("div")
  page.body.append(root)
  Object.defineProperty(page.documentElement, "clientWidth", { configurable: true, value: width })
  return { page, root }
}

const visualAt = (height: number, offsetTop = 0) => Object.assign(new window.EventTarget(), { height, offsetTop }) as unknown as VisualViewport

test("the mobile page refuses Safari page gestures and follows the layout viewport width", () => {
  const { page, root } = pageAt(390)
  const viewport = visualAt(844)
  const stop = installPhonePageViewport(root, page, viewport, () => null)
  try {
    expect(root.style.getPropertyValue("--phone-layout-width")).toBe("390px")
    const gesture = new window.Event("gesturestart", { cancelable: true })
    page.dispatchEvent(gesture)
    expect(gesture.defaultPrevented).toBe(true)

    Object.defineProperty(page.documentElement, "clientWidth", { configurable: true, value: 375 })
    viewport.dispatchEvent(new window.Event("resize"))
    expect(root.style.getPropertyValue("--phone-layout-width")).toBe("375px")
  } finally { stop() }
  const released = new window.Event("gesturestart", { cancelable: true })
  page.dispatchEvent(released)
  expect(released.defaultPrevented).toBe(false)
  expect(root.style.getPropertyValue("--phone-layout-width")).toBe("")
})

test("keyboard opening, panning, and closing keep the terminal above the keyboard", () => {
  const { page, root } = pageAt(820)
  const viewport = visualAt(1180)
  const stop = installPhonePageViewport(root, page, viewport, () => null)
  try {
    expect(root.style.getPropertyValue("--phone-layout-height")).toBe("1180px")
    Reflect.set(viewport, "height", 700)
    viewport.dispatchEvent(new window.Event("resize"))
    expect(root.style.getPropertyValue("--phone-layout-height")).toBe("700px")
    expect(root.style.getPropertyValue("--phone-layout-width")).toBe("820px")

    Reflect.set(viewport, "offsetTop", 85)
    viewport.dispatchEvent(new window.Event("scroll"))
    expect(root.style.getPropertyValue("--phone-layout-top")).toBe("85px")
    Reflect.set(viewport, "height", 1180)
    Reflect.set(viewport, "offsetTop", 0)
    viewport.dispatchEvent(new window.Event("resize"))
    expect(root.style.getPropertyValue("--phone-layout-height")).toBe("1180px")
    expect(root.style.getPropertyValue("--phone-layout-top")).toBe("0px")
  } finally { stop() }
  viewport.dispatchEvent(new window.Event("resize"))
  viewport.dispatchEvent(new window.Event("scroll"))
  expect(root.style.getPropertyValue("--phone-layout-height")).toBe("")
  expect(root.style.getPropertyValue("--phone-layout-top")).toBe("")
})

test("without a visual viewport the page retains its CSS height and top fallback", () => {
  const { page, root } = pageAt(390)
  const stop = installPhonePageViewport(root, page, undefined, () => null)
  try {
    expect(root.style.getPropertyValue("--phone-layout-width")).toBe("390px")
    expect(root.style.getPropertyValue("--phone-layout-height")).toBe("")
    expect(root.style.getPropertyValue("--phone-layout-top")).toBe("")
  } finally { stop() }
})

test("a short viewport reveals the focused input after layout without waiting for typing", async () => {
  const root = document.createElement("div")
  const input = document.createElement("textarea")
  root.append(input)
  document.body.append(root)
  root.getBoundingClientRect = () => ({ top: 0, bottom: 67 }) as DOMRect
  input.getBoundingClientRect = () => ({ top: 140.5 - root.scrollTop, bottom: 171.5 - root.scrollTop }) as DOMRect
  input.focus()
  const viewport = visualAt(304)
  const stop = installPhonePageViewport(root, document, viewport, () => null)
  const settle = () => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()))
  try {
    Reflect.set(viewport, "height", 67)
    viewport.dispatchEvent(new window.Event("resize"))
    await settle()
    expect(root.scrollTop).toBe(105)
    expect(root.style.getPropertyValue("--phone-layout-min-height")).toBe("240px")
    // A second viewport event must not move an already visible editor.
    viewport.dispatchEvent(new window.Event("scroll"))
    await settle()
    expect(root.scrollTop).toBe(105)
    // Teardown cancels a pending reveal as well as removing event listeners.
    root.scrollTop = 0
    viewport.dispatchEvent(new window.Event("resize"))
    stop()
    await settle()
    expect(root.scrollTop).toBe(0)
    expect(root.style.getPropertyValue("--phone-layout-min-height")).toBe("")
  } finally {
    stop()
    root.remove()
  }
})

test("the system bars the shell reports stand as insets beside the layout, follow a rotation, and leave with the page", () => {
  const { page, root } = pageAt(2000)
  let bars: SystemBarInsets | null = { top: 24, right: 0, bottom: 20, left: 32 }
  const viewport = visualAt(900)
  const stop = installPhonePageViewport(root, page, viewport, () => bars)
  try {
    expect(["top", "right", "bottom", "left"].map((side) => root.style.getPropertyValue(`--system-inset-${side}`))).toEqual(["24px", "0px", "20px", "32px"])
    bars = { top: 40, right: 0, bottom: 24, left: 0 }
    viewport.dispatchEvent(new window.Event("resize"))
    expect(root.style.getPropertyValue("--system-inset-top")).toBe("40px")
    bars = null
    viewport.dispatchEvent(new window.Event("resize"))
    expect(root.style.getPropertyValue("--system-inset-top")).toBe("")
    bars = { top: 24, right: 0, bottom: 20, left: 32 }
    viewport.dispatchEvent(new window.Event("resize"))
  } finally { stop() }
  expect(root.style.getPropertyValue("--system-inset-top")).toBe("")
})

test("Android's bars are read off the activity's bridge; any other host, or a malformed answer, says nothing", () => {
  const hostWith = (bridge: unknown) => Object.assign(Object.create(null), { TendSystemBars: bridge }) as Window
  expect(androidSystemBars(hostWith({ insets: () => '{"top":24.5,"right":0,"bottom":20,"left":32}' }))()).toEqual({ top: 24.5, right: 0, bottom: 20, left: 32 })
  expect(androidSystemBars(Object.create(null) as Window)()).toBeNull()
  expect(androidSystemBars(hostWith({ insets: () => "null" }))()).toBeNull()
  expect(androidSystemBars(hostWith({ insets: () => '{"top":-1,"right":0,"bottom":0,"left":0}' }))()).toBeNull()
  expect(androidSystemBars(hostWith({ insets: () => '{"top":1}' }))()).toBeNull()
})
