import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, jest, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"

import { Tip } from "./tip"

afterEach(() => {
  cleanup()
  jest.useRealTimers()
})

describe("a tip", () => {
  test("waits its delay on hover, then stands with its role and its words", async () => {
    jest.useFakeTimers()
    const view = render(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
    )
    const button = view.getByRole("button", { name: "go" })
    await act(async () => {
      fireEvent.pointerEnter(button, { pointerType: "mouse" })
      fireEvent.mouseEnter(button)
      fireEvent.mouseMove(button)
      jest.advanceTimersByTime(400)
    })
    const tooltip = document.body.querySelector('[role="tooltip"]')
    expect(tooltip).not.toBeNull()
    expect(tooltip?.textContent).toBe("Open on GitHub")
  })
})
