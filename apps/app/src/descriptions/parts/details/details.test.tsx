import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { Surface } from "../../../descriptions/description"
import { GARDEN_IN_VIEW } from "../../../descriptions/live"
import { NOTHING_BESIDE, type Seats } from "../../../descriptions/seats"
import { portsFor, SEEN_SEATS, UNSCRIPTED } from "../../../../test-support/descriptions/ports"
import { drawnLiveAt, recordedPresses } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")

test("Details says the garden's own Tendy in a line: its state, how long it has grown and how many grow inside it, then the line it last said", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Details("About Moss")])', fixture(), MOSS)
  const details = within(view.getByRole("region", { name: "About Moss" }))
  expect(details.getByText(/^Working · .+ · 5 Tendies$/)).toBeTruthy()
  expect(details.getByText("Slice 3 is up; the rounding cap waits on you.")).toBeTruthy()
})

test("a Tendy gone silent says how long, and not how long it has grown", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Details("About Fern")])', fixture(), TendyId.spelled("t-fern"))
  expect(within(view.getByRole("region", { name: "About Fern" })).getByText("Silent 18 min · 1 Tendy")).toBeTruthy()
})

test("Open terminal opens the Tendy's terminal", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Details("About Moss")])', fixture(), MOSS)
  fireEvent.click(view.getByRole("button", { name: "Open terminal" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "terminal", tendy: MOSS } }])
})

test("a Tendy waiting on the person leaves its state word to the Decision below it", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Details("About Linden")])', fixture(), TendyId.spelled("t-tidal-wren"))
  const details = within(view.getByRole("region", { name: "About Linden" }))
  expect([details.queryByText(/Needs you/) === null, details.queryByText(/^\d+h$/) === null]).toEqual([true, true])
})

test("a Tendy waiting on the person with nothing but its age left to say draws no state line, and keeps Open terminal", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Details("About Linden")])', fixture(), TendyId.spelled("t-tidal-wren"))
  const details = view.getByRole("region", { name: "About Linden" })
  expect([details.querySelectorAll("p").length, within(details).getByRole("button", { name: "Open terminal" }) !== null]).toEqual([0, true])
})

const besideMoss = (data: Data) => {
  const { presses } = recordedPresses(UNSCRIPTED)
  const seats: Seats = { ...SEEN_SEATS, beside: { ...NOTHING_BESIDE, shown: (tendy) => tendy === MOSS } }
  const ports = { ...portsFor({ data, now: FIXTURE_NOW, here: MOSS, inView: GARDEN_IN_VIEW }, presses, () => {}), seats }
  return within(render(<Surface text={'root = Stack("stack", [Details("About Moss")])'} ports={ports} />).getByRole("region", { name: "About Moss" }))
}

test("with the conversation beside, Details still says where its Tendy stands with its age, and not its last words", () => {
  const data: Data = { ...fixture(), tendies: fixture().tendies.map((tendy) => (tendy.id === MOSS ? { ...tendy, standing: { kind: "set", line: "Walking the beds before the frost", at: "2026-11-11T11:27:00.000Z" } } : tendy)) }
  const details = besideMoss(data)
  expect([details.queryByText("Walking the beds before the frost · 3m ago") !== null, details.queryByText("Slice 3 is up; the rounding cap waits on you.")]).toEqual([true, null])
})

test("with the conversation beside and no standing, Details draws no said line", () => {
  const details = besideMoss(fixture())
  expect([details.getByText(/^Working · .+ · 5 Tendies$/).tagName, details.queryByText("Slice 3 is up; the rounding cap waits on you.")]).toEqual(["P", null])
})
