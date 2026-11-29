import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")

test("Details draws no state, standing or said line: where its Tendy stands heads the conversation, or the foot", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Details("About Moss")])', fixture(), MOSS)
  const details = view.getByRole("region", { name: "About Moss" })
  expect([details.querySelectorAll("p").length, within(details).queryByText(/Working/), within(details).queryByText("Slice 3 is up; the rounding cap waits on you.")]).toEqual([0, null, null])
})

test("Open terminal opens the Tendy's terminal", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Details("About Moss")])', fixture(), MOSS)
  fireEvent.click(view.getByRole("button", { name: "Open terminal" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "terminal", tendy: MOSS } }])
})

test("a Tendy waiting on the person keeps Open terminal in Details", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Details("About Linden")])', fixture(), TendyId.spelled("t-tidal-wren"))
  const details = view.getByRole("region", { name: "About Linden" })
  expect([details.querySelectorAll("p").length, within(details).getByRole("button", { name: "Open terminal" }) !== null]).toEqual([0, true])
})
