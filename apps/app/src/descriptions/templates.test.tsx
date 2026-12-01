import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId, ToolkitId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { fixture, GARDEN_DESCRIPTION, HOME_DESCRIPTION, LEAD_DESCRIPTION } from "../../../../packages/view/src/fake"
import { GARDEN_TEMPLATE, HOME_TEMPLATE, LEAD_TEMPLATE } from "../../../../toolkits/board/index"
import { drawnLiveAt } from "../../test-support/descriptions/seen-live"
import { frame, openMenu } from "../../test-support/dom"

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

const answeredBy = (data: Data, tendy: TendyId): Data => {
  const [ask] = data.asks
  return ask === undefined ? data : { ...data, answered: [{ ask: { ...ask, from: tendy }, at: "2026-11-11T11:00:00Z", replies: [{ kind: "picked", labels: ["Per plan"] }] }] }
}

const detailsOpened = async (container: HTMLElement): Promise<HTMLElement> => {
  await act(async () => {
    openMenu(within(container.querySelector<HTMLElement>("[data-head-cluster]")!).getByRole("button", { name: /^More for / }))
    await frame()
  })
  await act(async () => {
    fireEvent.click(within(document.body).getByRole("menuitem", { name: /^Details/ }))
    await frame()
  })
  return within(document.body).getByRole("dialog", { name: "Details" })
}

test("Home's, a lead's and a worker's template keep the questions the person answered first behind Details, and never on the board itself", async () => {
  const seen: (readonly [boolean, boolean])[] = []
  for (const [template, tendy] of [[HOME_TEMPLATE, "t-juniper"], [LEAD_TEMPLATE, "t-moss"], [GARDEN_TEMPLATE, "t-tidal-wren"]] as const) {
    const { view } = drawnLiveAt(template, answeredBy(fixture(), TendyId.spelled(tendy)), TendyId.spelled(tendy))
    const onBoard = view.container.querySelector("[data-answered]") !== null
    const sheet = await detailsOpened(view.container)
    const first = sheet.querySelector("[data-answered]")
    const rest = [...sheet.querySelectorAll("section")].filter((one) => one.closest("[data-answered]") === null)
    seen.push([onBoard, first !== null && rest.every((one) => (first.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)])
    cleanup()
  }
  expect(seen).toEqual([[false, true], [false, true], [false, true]])
})

test("Home's Details keeps every question the person answered in the gardens further in, naming who asked", async () => {
  const { view } = drawnLiveAt(HOME_TEMPLATE, answeredBy(fixture(), WREN), TendyId.spelled("t-juniper"))
  const sheet = await detailsOpened(view.container)
  expect([...sheet.querySelectorAll<HTMLElement>("[data-answered-line]")].map((line) => line.textContent?.includes(`${fixture().tendies.find((one) => one.id === WREN)?.name} asked`))).toEqual([true])
})
