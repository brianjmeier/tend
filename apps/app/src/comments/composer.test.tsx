import "../../test-support/dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { FOCUS_RING } from "../kit/primitives"
import { Composer } from "./composer"

afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.phone
})

const ringOf = (phone: boolean): readonly string[] => {
  if (phone) document.documentElement.dataset.phone = ""
  const view = render(<Composer heading="On the page as a whole" spot="page" editing={null} unsent="" onKeep={() => {}} onCommit={() => {}} onClose={() => {}} />)
  const field = view.getByRole("textbox", { name: "Comment" })
  const ring = FOCUS_RING.split(" ").filter((one) => field.classList.contains(one))
  cleanup()
  return ring
}

test("the comment field draws the app's one focus ring, on a wide screen and on a phone alike", () => {
  expect([ringOf(false), ringOf(true)]).toEqual([FOCUS_RING.split(" "), FOCUS_RING.split(" ")])
})
