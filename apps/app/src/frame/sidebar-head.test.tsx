import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { fixture } from "../../../../packages/view/src/fake"
import { drawnLive } from "../../test-support/descriptions/seen-live"
import { WINDOW_REACH } from "../kit/offered"
import { frameFor } from "./frame"

afterEach(cleanup)

test("the frame's sidebar is headed by Tend's wordmark, the leaf beside Tend in the hand face, and no heading or press says it again", () => {
  const { view } = drawnLive(frameFor(WINDOW_REACH.offered), fixture())
  const side = within(view.getByRole("navigation", { name: "Gardens" }))
  const mark = view.getByRole("navigation", { name: "Gardens" }).querySelector<HTMLElement>("[data-wordmark]")!
  expect(mark.textContent).toBe("Tend")
  expect(side.getByText("Tend").className).toContain("type-wordmark")
  expect(side.queryByRole("heading", { name: "Tend" })).toBeNull()
  expect(side.queryByRole("button", { name: "Tend" })).toBeNull()
})
