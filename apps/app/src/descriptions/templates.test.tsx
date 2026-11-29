import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId, ToolkitId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { fixture, GARDEN_DESCRIPTION, HOME_DESCRIPTION, LEAD_DESCRIPTION, PULL_REQUEST_DESCRIPTION } from "../../../../packages/view/src/fake"
import { GARDEN_TEMPLATE, HOME_TEMPLATE, LEAD_TEMPLATE } from "../../../../toolkits/board/index"
import { PULL_REQUEST_TEMPLATE } from "../../../../toolkits/pr/template"
import { drawnLiveAt } from "../../test-support/descriptions/seen-live"

afterEach(cleanup)

const WREN = TendyId.spelled("t-tidal-wren")

test("the test gardens carry what the daemon hands a garden before its Tendy writes one: Home's template on Home and its role's board template on every other", () => {
  expect([HOME_DESCRIPTION, GARDEN_DESCRIPTION, LEAD_DESCRIPTION, PULL_REQUEST_DESCRIPTION]).toEqual([HOME_TEMPLATE, GARDEN_TEMPLATE, LEAD_TEMPLATE, PULL_REQUEST_TEMPLATE])
  expect(fixture().descriptions.map((one) => one.text === HOME_DESCRIPTION)).toEqual(fixture().tendies.map((one) => one.parent === null))
})

test("no template Tend ships names Details, a part that draws nothing", () => {
  expect([HOME_TEMPLATE, GARDEN_TEMPLATE, LEAD_TEMPLATE, PULL_REQUEST_TEMPLATE].filter((one) => one.includes("Details("))).toEqual([])
})

const wrenHolding = (data: Data): Data => ({ ...data, tendies: data.tendies.map((each) => (each.id === WREN ? { ...each, holds: { toolkits: [{ toolkit: ToolkitId.spelled("follow-ups"), name: "Follow-ups", from: [{ kind: "garden", at: TendyId.spelled("t-moss") }] }], listeners: [], looking: { kind: "looks" } } } : each)) })

const regionsIn = (container: HTMLElement): readonly string[] => [...container.querySelectorAll("section[aria-label], section[aria-labelledby]")].map((one) => one.getAttribute("aria-label") ?? document.getElementById(one.getAttribute("aria-labelledby") ?? "")?.textContent ?? "")

test("a lead's template draws no state region under the head, its Tendies' work in its body, keeps what they hold behind Details, and counts them by role nowhere", () => {
  const { view } = drawnLiveAt(LEAD_TEMPLATE, wrenHolding(fixture()), TendyId.spelled("t-moss"))
  const regions = regionsIn(view.container)
  expect([regions.includes("State"), regions.includes("Working here"), regions.includes("Always running"), regions.includes("Held here")]).toEqual([false, true, false, false])
})

test("a worker's template draws no state region under the head and keeps what it holds behind Details", () => {
  const { view } = drawnLiveAt(GARDEN_TEMPLATE, wrenHolding(fixture()), WREN)
  const regions = regionsIn(view.container)
  expect([regions.includes("State"), regions.includes("Held here")]).toEqual([false, false])
})

test("a Fixer's template offers Open terminal at its head's end, and it opens what a worker's opens", () => {
  const opened = (template: string): unknown => {
    const { view, seen } = drawnLiveAt(template, fixture(), WREN)
    fireEvent.click(view.getByRole("button", { name: "Open terminal" }))
    cleanup()
    return seen.acts
  }
  expect(opened(PULL_REQUEST_TEMPLATE)).toEqual(opened(GARDEN_TEMPLATE))
})
