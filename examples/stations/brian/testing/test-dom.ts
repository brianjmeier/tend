import "./dom-globals"
import { fireEvent } from "@testing-library/dom"
import { act } from "@testing-library/react"

export { setScreenWidth } from "./dom-globals"

export const openMenu = (trigger: Element): void => {
  const real = globalThis.requestAnimationFrame
  const inline = ((callback: FrameRequestCallback): number => {
    callback(0)
    return 0
  }) as typeof globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = inline
  try {
    act(() => {
      fireEvent.pointerDown(trigger, { pointerType: "mouse", button: 0 })
      fireEvent.mouseDown(trigger, { button: 0 })
    })
  } finally {
    globalThis.requestAnimationFrame = real
  }
}
