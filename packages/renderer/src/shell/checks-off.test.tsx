import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../test-support/render"
import type { TendBoardMachinePin, TendBoardStation } from "../../../protocol/src/client"
import { ChecksOffMarker, ChecksOffRow, ChecksSettings } from "./checks-off"
import { boardStation } from "../../../protocol/test-support/board-snapshots"
afterEach(cleanup)

const OFF_SINCE = "2026-11-12T00:25:00.000Z"

const stationOf = (id: string, title: string, checker?: TendBoardStation["checker"]): TendBoardStation => boardStation(id, {
  title,
  updatedRevision: 1,
  ...(checker === undefined ? {} : { checker }),
})

const pins: readonly TendBoardMachinePin[] = [{ stationId: "safety", machineId: "dev", isThisMachine: false, pinned: "brian_theoai_ai@dev-brian", declared: null }]

const switching = () => {
  const flips: (readonly [string, "on" | "off"])[] = []
  return { flips, client: { switchChecks: async (stationId: string, checks: "on" | "off") => { flips.push([stationId, checks]) } } }
}

const refuseLoudly = (error: unknown) => { throw error }

test("the window shows that Safety is off, where and since when, while it is off, and its press turns it back on", async () => {
  const { flips, client } = switching()
  const view = render(<ChecksOffMarker stations={[stationOf("workers", "Workers"), stationOf("safety", "Safety", { offSince: OFF_SINCE })]} pins={pins} client={client} onRefuse={refuseLoudly} />)
  const marker = view.getByRole("status")
  expect(marker.textContent).toContain("Safety is off on dev-brian since")
  expect(marker.textContent).toContain("agents' calls there run without a check.")
  fireEvent.click(view.getByRole("button", { name: "Turn Safety back on" }))
  await waitFor(() => expect(flips).toEqual([["safety", "on"]]))
})

test("no marker while checks are on, nor for a station that is not a checker", () => {
  const { client } = switching()
  const view = render(<ChecksOffMarker stations={[stationOf("workers", "Workers"), stationOf("safety", "Safety", { offSince: null })]} pins={pins} client={client} onRefuse={refuseLoudly} />)
  expect(view.queryByRole("status")).toBeNull()
})

test("the sidebar row under the checker reads Off since its time", () => {
  const view = render(<ChecksOffRow offSince={OFF_SINCE} phone={false} />)
  expect(view.getByRole("status").textContent).toStartWith("Off since ")
})

test("Settings lists the checker with its switch: off when it checks, back on when it is off", async () => {
  const { flips, client } = switching()
  const on = render(<ChecksSettings stations={[stationOf("safety", "Safety", { offSince: null })]} pins={pins} client={client} onRefuse={refuseLoudly} phone={false} />)
  expect(on.getByText("Checking every call")).toBeTruthy()
  fireEvent.click(on.getByRole("button", { name: "Turn Safety off" }))
  await waitFor(() => expect(flips).toEqual([["safety", "off"]]))
  cleanup()
  const off = render(<ChecksSettings stations={[stationOf("safety", "Safety", { offSince: OFF_SINCE })]} pins={pins} client={client} onRefuse={refuseLoudly} phone={false} />)
  fireEvent.click(off.getByRole("button", { name: "Turn Safety back on" }))
  await waitFor(() => expect(flips).toEqual([["safety", "off"], ["safety", "on"]]))
})

test("Settings shows nothing on a board with no checker", () => {
  const { client } = switching()
  const view = render(<ChecksSettings stations={[stationOf("workers", "Workers")]} pins={pins} client={client} onRefuse={refuseLoudly} phone={false} />)
  expect(view.queryByRole("region")).toBeNull()
  expect(view.container.textContent).toBe("")
})
