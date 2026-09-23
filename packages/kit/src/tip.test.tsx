import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"

import { Tip, TIP_DELAY_MS } from "./tip"
import { renderOnClock, standKit } from "../test-support/render-on-clock"

afterEach(cleanup)

/** The pointer comes to rest on the trigger, as a hand's does. */
const rest = (element: Element) =>
  act(() => {
    fireEvent.pointerEnter(element, { pointerType: "mouse" })
    fireEvent.mouseEnter(element)
    fireEvent.mouseMove(element)
  })
/** The pointer moves off the trigger. */
const leave = (element: Element) =>
  act(() => {
    fireEvent.mouseLeave(element)
    fireEvent.pointerLeave(element, { pointerType: "mouse" })
  })
const tooltip = () => document.body.querySelector('[role="tooltip"]')

describe("a tip", () => {
  /* The delay is the Tip's own timer on the kit's clock, so the test steps
     it: nothing until the delay has passed, the words at it. */
  test("waits its delay on the kit's clock, then stands with its role and its words", async () => {
    const { view, clock, advance, advanceSettled } = renderOnClock(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
    )
    expect(TIP_DELAY_MS).toBe(400)
    await rest(view.getByRole("button", { name: "go" }))
    expect(tooltip()).toBeNull()
    expect(clock.pending()).toEqual([TIP_DELAY_MS])
    advance(TIP_DELAY_MS - 1)
    expect(tooltip()).toBeNull()
    /* Settled: the popup that stands at the delay positions itself after
       it mounts. */
    await advanceSettled(1)
    expect(tooltip()?.textContent).toBe("Open on GitHub")
  })

  test("a pointer that leaves before the delay disarms it: no tip stands on nothing", async () => {
    const { view, clock, advance } = renderOnClock(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
    )
    const button = view.getByRole("button", { name: "go" })
    await rest(button)
    advance(TIP_DELAY_MS - 1)
    await leave(button)
    expect(clock.pending()).toEqual([])
    advance(TIP_DELAY_MS)
    expect(tooltip()).toBeNull()
  })

  test("a delay stood over the tree is the one the tip waits: with none, the words stand as the pointer rests", async () => {
    const view = render(standKit(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
      { tipDelay: 0 },
    ))
    await rest(view.getByRole("button", { name: "go" }))
    expect(tooltip()?.textContent).toBe("Open on GitHub")
  })
})
