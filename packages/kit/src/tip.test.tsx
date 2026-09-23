import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { Tip, TIP_DELAY_MS, TipDelayContext } from "./tip"

afterEach(cleanup)

/** The pointer comes to rest on the trigger, as a hand's does. */
const rest = (element: Element) =>
  act(() => {
    fireEvent.pointerEnter(element, { pointerType: "mouse" })
    fireEvent.mouseEnter(element)
    fireEvent.mouseMove(element)
  })
const tooltip = () => document.body.querySelector('[role="tooltip"]')

describe("a tip", () => {
  /* The wait is the tooltip library's own timer, which no clock of the
     kit's reaches: this one test proves the default delay on the real
     clock — nothing before it, the words once it has passed — and every
     other tip test in the tree stands a zero delay over its tree. */
  test("waits its delay on hover, then stands with its role and its words", async () => {
    const view = render(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
    )
    await rest(view.getByRole("button", { name: "go" }))
    expect(TIP_DELAY_MS).toBe(400)
    expect(tooltip()).toBeNull()
    await waitFor(() => expect(tooltip() !== null).toBe(true), { timeout: TIP_DELAY_MS + 1_500, interval: 20 })
    expect(tooltip()?.textContent).toBe("Open on GitHub")
  })

  test("a delay stood over the tree is the one the tip waits: with none, the words stand as the pointer rests", async () => {
    const view = render(
      <TipDelayContext.Provider value={0}>
        <Tip text="Open on GitHub">
          <button>go</button>
        </Tip>
      </TipDelayContext.Provider>,
    )
    await rest(view.getByRole("button", { name: "go" }))
    expect(tooltip()?.textContent).toBe("Open on GitHub")
  })
})
