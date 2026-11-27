import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { TendyId, ToolkitId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { fixture } from "../../../../packages/view/src/fake"
import { GARDEN_TEMPLATE, LEAD_TEMPLATE } from "../../../../toolkits/board/index"
import { drawnLiveAt } from "../../test-support/descriptions/seen-live"

afterEach(cleanup)

const WREN = TendyId.spelled("t-tidal-wren")

const wrenHolding = (data: Data): Data => ({ ...data, tendies: data.tendies.map((each) => (each.id === WREN ? { ...each, holds: { toolkits: [{ toolkit: ToolkitId.spelled("follow-ups"), name: "Follow-ups", from: [{ kind: "garden", at: TendyId.spelled("t-moss") }] }], listeners: [], looking: { kind: "looks" } } } : each)) })

const regionsIn = (container: HTMLElement): readonly string[] => [...container.querySelectorAll("section[aria-label], section[aria-labelledby]")].map((one) => one.getAttribute("aria-label") ?? document.getElementById(one.getAttribute("aria-labelledby") ?? "")?.textContent ?? "")

test("a lead's template says its Tendy's details under the head and what its Tendies hold after its work, and counts them by role nowhere", () => {
  const { view } = drawnLiveAt(LEAD_TEMPLATE, wrenHolding(fixture()), TendyId.spelled("t-moss"))
  const regions = regionsIn(view.container)
  expect(regions[0]).toBe("Details")
  expect([regions.includes("Working here"), regions.includes("Always running"), regions.at(-1)]).toEqual([true, false, "Held here"])
})

test("a worker's template says its Tendy's details under the head and what it holds last", () => {
  const { view } = drawnLiveAt(GARDEN_TEMPLATE, wrenHolding(fixture()), WREN)
  const regions = regionsIn(view.container)
  expect(regions[0]).toBe("Details")
  expect(regions.at(-1)).toBe("Held here")
})
