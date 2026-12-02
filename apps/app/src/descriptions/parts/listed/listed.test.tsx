import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId, type Json } from "../../../../../../packages/protocol/src/index"
import { fixture, LEASES_VALUE } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const LEASES = { name: "databases.leases", params: {} }

const homeReading = (data: Data, value: Json): Data => ({
  ...data,
  tendies: data.tendies.map((tendy) => (tendy.parent === null ? { ...tendy, readings: [{ source: LEASES, every: 60_000, read: { at: "2026-11-11T11:30:00.000Z", kind: "read" as const, value } }] } : tendy)),
})

const unpressed = (data: Data): Data => {
  const value = LEASES_VALUE as { readonly from: string; readonly groups: Json; readonly items: readonly Record<string, Json>[] }
  return homeReading(data, { from: value.from, groups: value.groups, items: value.items.map((item) => ({ ...item, press: null })) })
}

test("Listed draws the rows a toolkit publishes for that region under the region's title, each whole on one line: the Tendy it is about, its state, where it is reached, then what it needs", () => {
  const { view } = drawnLive('root = Stack("stack", [Listed("databases")])', unpressed(fixture()))
  expect(view.getByRole("heading", { name: "Databases" })).toBeTruthy()
  expect([...view.container.querySelectorAll("[data-list-row]")].map((row) => row.textContent)).toEqual(["Mossready127.0.0.1:54322database only", "Fernwaiting for room: 8 of 8 are runningdatabase, API and sign-in"])
})

test("Listed says beside its title how many rows it holds, the same count as the rows it draws", () => {
  const { view } = drawnLive('root = Stack("stack", [Listed("databases")])', unpressed(fixture()))
  const heading = view.getByRole("heading", { name: "Databases" })
  expect([heading.nextElementSibling?.textContent, view.container.querySelectorAll("[data-list-row]").length]).toEqual(["2", 2])
})

test("a list's source is not named again when its toolkit's name is the list's title, and is named by that name when it is not", () => {
  const same = drawnLive('root = Stack("stack", [Listed("databases")])', unpressed(fixture())).view
  const sameSaid = same.container.querySelector("section")?.textContent ?? ""
  cleanup()
  const value = LEASES_VALUE as { readonly groups: Json; readonly items: readonly Record<string, Json>[] }
  const other = drawnLive('root = Stack("stack", [Listed("databases")])', homeReading(fixture(), { from: "Pull requests", groups: value.groups, items: value.items.map((item) => ({ ...item, press: null })) })).view
  expect([sameSaid.split("Databases").length - 1, sameSaid.includes("from"), other.getByText("from Pull requests") !== null]).toEqual([1, false, true])
})

test("pressing the Tendy a row is about opens that Tendy", () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Listed("databases")])', unpressed(fixture()))
  fireEvent.click(view.getByRole("button", { name: "Fern" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-fern") } }])
})

test("Listed of a region whose toolkit lists nothing draws its heading and one line that nothing is listed yet", () => {
  const { view } = drawnLive('root = Stack("stack", [Listed("databases")])', homeReading(fixture(), { from: "Databases", groups: [], items: [] }))
  expect([view.queryByRole("heading", { name: "Databases" }) === null, view.queryByText("Nothing is listed here yet.") === null]).toEqual([false, false])
})

test("Listed of a region whose toolkit says its list is not here draws nothing at all", () => {
  const { view } = drawnLive('root = Stack("stack", [Listed("databases")])', homeReading(fixture(), { from: "Databases", kind: "not here" }))
  expect(view.container.textContent).toBe("")
})

test("Listed of a region the garden lacks yet draws nothing", () => {
  const { view } = drawnLive('root = Stack("stack", [Listed("landable")])', fixture())
  expect(view.container.textContent).toBe("")
})
