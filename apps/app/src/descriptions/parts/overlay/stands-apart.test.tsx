import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { Description } from "../../description"
import { IN_THE_BOX } from "../../../kit-page/box"
import { OverlaysIn } from "../../place"
import { drawnFrom } from "../seen"

afterEach(cleanup)

const PANELS = [
  'Overlay("Talk", @Do("close"), [Text("Hello")])',
  'Sheet("Billing", @Do("close"), [Text("Hello")])',
  'Confirm("Remove it?", "It goes.", "Remove", "x", @Do("remove"), @Do("close"))',
] as const

const looksOf = (container: HTMLElement) => {
  const dim = container.querySelector("[data-dimmed]")
  const panel = dim?.querySelector('[role="dialog"], [role="alertdialog"]')
  return { dim: dim?.className.includes("bg-scrim-strong") ?? false, edge: panel?.className.includes("ring-overlay-edge") ?? false }
}

test("Overlay, Sheet and Confirm dim the window strongly and carry an edge that stands off the dimmed garden", () => {
  const seen = PANELS.map((panel) => {
    const { container } = drawnFrom(`root = Stack("stack", [${panel}])`)
    const looks = looksOf(container)
    cleanup()
    return looks
  })
  expect(seen).toEqual(PANELS.map(() => ({ dim: true, edge: true })))
})

test("in the kit page's box they dim and stand apart the same way", () => {
  const seen = PANELS.map((panel) => {
    const { container } = render(
      <OverlaysIn place={IN_THE_BOX}>
        <Description text={`root = Stack("stack", [${panel}])`} onDo={() => {}} />
      </OverlaysIn>,
    )
    const looks = looksOf(container)
    cleanup()
    return looks
  })
  expect(seen).toEqual(PANELS.map(() => ({ dim: true, edge: true })))
})

test("a Toast is drawn in the toast colours, which are the chrome in light and inverted in dark, and its presses are drawn for it", () => {
  const { container } = drawnFrom('root = Stack("stack", [Toast("Answered.", "Take back", "retry", @Do("take back"), @Do("dismiss"))])')
  const pill = container.querySelector("[data-toast]")
  const presses = [...(pill?.querySelectorAll("button") ?? [])].map((press) => press.className)
  expect([pill?.className.includes("bg-toast") ?? false, pill?.className.includes("bg-chrome") ?? true, presses.map((press) => press.includes("toast"))]).toEqual([true, false, [true, true]])
})
