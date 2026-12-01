import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId, ToolkitId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { fixture, GARDEN_DESCRIPTION, HOME_DESCRIPTION, LEAD_DESCRIPTION } from "../../../../packages/view/src/fake"
import { GARDEN_TEMPLATE, HOME_TEMPLATE, LEAD_TEMPLATE } from "../../../../toolkits/board/index"
import { drawnLiveAt } from "../../test-support/descriptions/seen-live"

afterEach(cleanup)

const WREN = TendyId.spelled("t-tidal-wren")

test("the test gardens carry what the daemon hands a garden before its Tendy writes one: Home's template on Home and its role's board template on every other", () => {
  expect([HOME_DESCRIPTION, GARDEN_DESCRIPTION, LEAD_DESCRIPTION]).toEqual([HOME_TEMPLATE, GARDEN_TEMPLATE, LEAD_TEMPLATE])
  expect(fixture().descriptions.map((one) => one.text === HOME_DESCRIPTION)).toEqual(fixture().tendies.map((one) => one.parent === null))
})

test("no template Tend ships names Details, a part that draws nothing", () => {
  expect([HOME_TEMPLATE, GARDEN_TEMPLATE, LEAD_TEMPLATE].filter((one) => one.includes("Details("))).toEqual([])
})

const wrenHolding = (data: Data): Data => ({ ...data, tendies: data.tendies.map((each) => (each.id === WREN ? { ...each, holds: { toolkits: [{ toolkit: ToolkitId.spelled("follow-ups"), name: "Follow-ups", from: [{ kind: "garden", at: TendyId.spelled("t-moss") }] }], listeners: [], looking: { kind: "looks" } } } : each)) })

const regionsIn = (container: HTMLElement): readonly string[] => [...container.querySelectorAll("section[aria-label], section[aria-labelledby]")].map((one) => one.getAttribute("aria-label") ?? document.getElementById(one.getAttribute("aria-labelledby") ?? "")?.textContent ?? "")

test("a lead's template draws no state region under the head, its Tendies' work in its body, keeps what they hold behind Details, and counts them by role nowhere", () => {
  const { view } = drawnLiveAt(LEAD_TEMPLATE, wrenHolding(fixture()), TendyId.spelled("t-moss"))
  const regions = regionsIn(view.container)
  expect([regions.includes("State"), regions.includes("Working here"), regions.includes("Always running"), regions.includes("Held here")]).toEqual([false, true, false, false])
})

test("a lead's template draws the pages its Tendy wrote before the Tendies working in its garden", () => {
  const { view } = drawnLiveAt(LEAD_TEMPLATE, fixture(), TendyId.spelled("t-moss"))
  const page = view.container.querySelector('[data-region-part="plan"]')!
  const working = view.container.querySelector('section[aria-label="Working here"]')!
  expect(page.compareDocumentPosition(working) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})

test("a worker's template draws no state region under the head and keeps what it holds behind Details", () => {
  const { view } = drawnLiveAt(GARDEN_TEMPLATE, wrenHolding(fixture()), WREN)
  const regions = regionsIn(view.container)
  expect([regions.includes("State"), regions.includes("Held here")]).toEqual([false, false])
})

test("a Fixer is handed the garden's template, whose head offers Open terminal at its end", () => {
  const handed = fixture().descriptions.find((one) => one.tendy === WREN)?.text
  const { view, seen } = drawnLiveAt(GARDEN_TEMPLATE, fixture(), WREN)
  fireEvent.click(view.getByRole("button", { name: "Open terminal" }))
  expect([handed === GARDEN_TEMPLATE, seen.acts.length]).toEqual([true, 1])
})

test("no template Tend ships names Answered, and Home's head holds no Details: the answered questions are reached from More on every board", () => {
  expect([[HOME_TEMPLATE, GARDEN_TEMPLATE, LEAD_TEMPLATE].filter((one) => one.includes("Answered(")), HOME_TEMPLATE.includes("More(")]).toEqual([[], false])
})
