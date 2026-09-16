/**
 * A suggestion stands bottom-right with one press and its glyph, says what
 * it offers, and leaves by itself: the press runs it, the x dismisses it,
 * the clock dismisses it after its ttl — unless the pointer is over it.
 */

import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, jest, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"

import { Suggestion } from "./index"

afterEach(() => {
  cleanup()
  jest.useRealTimers()
})

const suggestionOf = (onPress: () => void, onDismiss: () => void) =>
  render(
    <Suggestion action={{ label: "Draft all", icon: "git", onPress }} onDismiss={onDismiss}>
      Draft the 2 PRs stacked on #3394 too?
    </Suggestion>,
  )

describe("a suggestion", () => {
  test("says the sentence and offers the one press with its glyph; the press runs it, the x dismisses it", () => {
    let pressed = 0
    let dismissed = 0
    const view = suggestionOf(() => { pressed += 1 }, () => { dismissed += 1 })
    const status = view.getByRole("status")
    expect(status.textContent).toContain("Draft the 2 PRs stacked on #3394 too?")
    const press = view.getByRole("button", { name: "Draft all" })
    expect(press.querySelector("svg")).not.toBeNull()
    fireEvent.click(press)
    expect([pressed, dismissed]).toEqual([1, 0])
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }))
    expect([pressed, dismissed]).toEqual([1, 1])
  })

  test("leaves by itself once its ttl has run, and not a moment before", () => {
    jest.useFakeTimers()
    let dismissed = 0
    suggestionOf(() => {}, () => { dismissed += 1 })
    act(() => { jest.advanceTimersByTime(7_999) })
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
})
