/**
 * A suggestion stands bottom-right with one press and its glyph, says what
 * it offers, and leaves by itself: the press runs it, the x dismisses it,
 * the clock dismisses it after its ttl — unless the pointer is over it. It
 * slides in and out, and a hairline along its foot drains over the stand,
 * holding still under the pointer.
 */

import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, jest, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"

import { Suggestion } from "./index"
import { SUGGESTION_LEAVE_MS } from "./overlays"

const realMatchMedia = window.matchMedia

afterEach(() => {
  cleanup()
  jest.useRealTimers()
  window.matchMedia = realMatchMedia
})

const suggestionOf = (onPress: () => void, onDismiss: () => void) =>
  render(
    <Suggestion action={{ label: "Draft all", icon: "git", onPress }} onDismiss={onDismiss}>
      Draft the 2 PRs stacked on #3394 too?
    </Suggestion>,
  )

const reducedMotion = () => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("reduce"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

describe("a suggestion", () => {
  test("says the sentence and offers the one press with its glyph; the press runs it at once and the card leaves, the x leaves the same way", () => {
    jest.useFakeTimers()
    let pressed = 0
    let dismissed = 0
    const view = suggestionOf(() => { pressed += 1 }, () => { dismissed += 1 })
    const status = view.getByRole("status")
    expect(status.textContent).toContain("Draft the 2 PRs stacked on #3394 too?")
    const press = view.getByRole("button", { name: "Draft all" })
    expect(press.querySelector("svg")).not.toBeNull()
    fireEvent.click(press)
    expect([pressed, dismissed]).toEqual([1, 0])
    expect(status.getAttribute("data-phase")).toBe("leaving")
    act(() => { jest.advanceTimersByTime(SUGGESTION_LEAVE_MS) })
    expect([pressed, dismissed]).toEqual([1, 1])
    cleanup()
    const again = suggestionOf(() => { pressed += 1 }, () => { dismissed += 1 })
    fireEvent.click(again.getByRole("button", { name: "Dismiss" }))
    expect(again.getByRole("status").getAttribute("data-phase")).toBe("leaving")
    expect([pressed, dismissed]).toEqual([1, 1])
    act(() => { jest.advanceTimersByTime(SUGGESTION_LEAVE_MS) })
    expect([pressed, dismissed]).toEqual([1, 2])
  })

  test("leaves by itself once its ttl has run, and not a moment before — the slide out is the last slice of the stand", () => {
    jest.useFakeTimers()
    let dismissed = 0
    const view = suggestionOf(() => {}, () => { dismissed += 1 })
    act(() => { jest.advanceTimersByTime(8_000 - SUGGESTION_LEAVE_MS) })
    expect(view.getByRole("status").getAttribute("data-phase")).toBe("leaving")
    act(() => { jest.advanceTimersByTime(SUGGESTION_LEAVE_MS - 1) })
    expect(dismissed).toBe(0)
    act(() => { jest.advanceTimersByTime(1) })
    expect(dismissed).toBe(1)
  })

  test("stays while the pointer is over it, and the clock starts over once the pointer leaves", () => {
    jest.useFakeTimers()
    let dismissed = 0
    const view = suggestionOf(() => {}, () => { dismissed += 1 })
    act(() => { jest.advanceTimersByTime(5_000) })
    fireEvent.mouseEnter(view.getByRole("status"))
    act(() => { jest.advanceTimersByTime(20_000) })
    expect(dismissed).toBe(0)
    fireEvent.mouseLeave(view.getByRole("status"))
    act(() => { jest.advanceTimersByTime(7_999) })
    expect(dismissed).toBe(0)
    act(() => { jest.advanceTimersByTime(1) })
    expect(dismissed).toBe(1)
  })

  test("the hairline along its foot drains over the stand, holds still under the pointer, and drains afresh once the pointer leaves", () => {
    const view = suggestionOf(() => {}, () => {})
    const status = view.getByRole("status")
    const bar = () => status.querySelector("[data-countdown]") as HTMLElement
    expect(bar().getAttribute("aria-hidden")).toBe("true")
    expect(bar().getAttribute("data-countdown")).toBe("running")
    expect(bar().style.animationDuration).toBe(`${8_000 - SUGGESTION_LEAVE_MS}ms`)
    fireEvent.mouseEnter(status)
    expect(bar().getAttribute("data-countdown")).toBe("paused")
    const held = bar()
    fireEvent.mouseLeave(status)
    expect(bar().getAttribute("data-countdown")).toBe("running")
    expect(bar()).not.toBe(held)
  })

  test("under reduced motion nothing slides: the card stands at once and the x dismisses at once", () => {
    reducedMotion()
    let dismissed = 0
    const view = suggestionOf(() => {}, () => { dismissed += 1 })
    expect(view.getByRole("status").getAttribute("data-phase")).toBe("standing")
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }))
    expect(dismissed).toBe(1)
  })
})
