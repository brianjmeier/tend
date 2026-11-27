import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { ToolkitId, TendyId, type TendyHolds } from "../../../../../../packages/protocol/src/index"
import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const FERN = TendyId.spelled("t-fern")
const EMBER = TendyId.spelled("t-ember")

const minutesBefore = (minutes: number): string => new Date(FIXTURE_NOW - minutes * 60_000).toISOString()

const EMBER_HOLDS: TendyHolds = {
  toolkits: [
    { toolkit: ToolkitId.spelled("pr"), name: "Pull requests", from: [{ kind: "role" }] },
    { toolkit: ToolkitId.spelled("follow-ups"), name: "Follow-ups", from: [{ kind: "garden", at: FERN }] },
  ],
  listeners: [{ of: { kind: "toolkit", toolkit: ToolkitId.spelled("follow-ups"), id: "due" }, every: 15 * 60_000, looked: minutesBefore(5), acted: null, failed: { at: minutesBefore(5), what: "crashed", why: "no pull request is held" } }],
  looking: { kind: "looks" },
}

const holding = (data: Data): Data => ({ ...data, tendies: data.tendies.map((each) => (each.id === EMBER ? { ...each, holds: EMBER_HOLDS } : each)) })

test("Holds names each Tendy in the garden with its role and what it holds, each toolkit beyond its role's with why, and each listener with its last failure; it draws no press", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Holds("Held here")])', holding(fixture()), FERN)
  const holds = within(view.getByRole("region", { name: "Held here" }))
  expect(holds.getAllByRole("heading", { level: 4 }).map((one) => one.textContent)).toEqual(["fern", "ember", "still sedge"])
  const ember = within(holds.getByRole("heading", { name: "ember" }).closest("li") as HTMLElement)
  expect([ember.getByText("Fixer"), ember.getByText("Follow-ups"), ember.getByText("the setting of fern adds it to the Fixers inside it"), ember.getByText("5m ago it crashed: no pull request is held")].every(Boolean)).toBe(true)
  expect(within(holds.getByRole("heading", { name: "fern" }).closest("li") as HTMLElement).getByText("Holds only what every Builder holds.")).toBeTruthy()
  expect(holds.queryAllByRole("button")).toEqual([])
})

test("a garden where no Tendy has a listener says so once", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Holds("Held here")])', fixture(), FERN)
  expect(within(view.getByRole("region", { name: "Held here" })).getByText("No Tendy here has a listener.")).toBeTruthy()
})
