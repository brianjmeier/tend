import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { ProgramName, RoleId, type Json } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { heldRecents, pickerHost } from "../../test-support/picker"
import { renderOnTheMac } from "../../test-support/reach"
import { fakeScroll } from "../../test-support/scroll"
import type { Notice } from "../kit/refusal"
import { TimersContext } from "../kit/timers"
import { ScrollContext } from "../transcript/scroll"
import { FallbackMaps, type KeptMap, type MapOffers } from "./fallbacks"

afterEach(cleanup)

const PI = { name: ProgramName.spelled("pi"), kind: "pi", on: true, models: null, accounts: [] }
const OFFERS: MapOffers = {
  picks: new Map([["local", { kind: "read", pickable: { entries: [PI], ladders: [] } }]]),
  machines: [{ value: "local", label: "This Mac" }],
  roles: [{ value: RoleId.spelled("builder"), label: "Builder" }],
}
const ROUTE = { program: "pi", credential: { kind: "own" }, model: null, effort: null }
const MINE = { name: "mine", serves: ["rest"], start: "a", cards: [{ id: "a", route: ROUTE, at: { x: 0, y: 0 } }], lines: [] }
const ABOVE = { ...MINE, name: "above" }
const MAPS: readonly KeptMap[] = [
  { value: ABOVE, keptAbove: "from Home" },
  { value: MINE, keptAbove: null },
]

const hosted = (write: (own: readonly Json[]) => Promise<Notice | null>) =>
  renderOnTheMac(
    <ScrollContext.Provider value={fakeScroll()}>
      <TimersContext.Provider value={manualClock(0)}>
        <FallbackMaps maps={MAPS} offers={OFFERS} picker={pickerHost(0, heldRecents([], []))} write={write} />
      </TimersContext.Provider>
    </ScrollContext.Provider>,
  )

const mapRow = (name: string): HTMLElement => document.querySelector(`[data-fallback-map="${name}"]`) as HTMLElement

describe("the fallback map editor hosted on its own", () => {
  test("draws the maps it is handed and no heading of its own; one kept above says where with the words it is handed and has no presses", async () => {
    const view = hosted(async () => null)
    await waitFor(() => expect([mapRow("mine"), mapRow("above")].every((one) => one !== null)).toBe(true))
    expect([view.queryAllByRole("heading"), within(mapRow("above")).getByText("from Home") !== null, within(mapRow("above")).queryByRole("button", { name: "Remove above" })]).toEqual([[], true, null])
  })

  test("every change is its one write of the whole list kept here, the maps kept above left out", async () => {
    const writes: (readonly Json[])[] = []
    hosted(async (own) => {
      writes.push(own)
      return null
    })
    await waitFor(() => expect(mapRow("mine")).not.toBeNull())
    await act(async () => void fireEvent.click(within(mapRow("mine")).getByRole("button", { name: "Builder" })))
    expect(writes).toEqual([[{ ...MINE, serves: ["rest", "builder"] }]])
  })

  test("a write refused says its words under the map", async () => {
    hosted(async () => ({ tone: "error", words: "the daemon refused it" }))
    await waitFor(() => expect(mapRow("mine")).not.toBeNull())
    await act(async () => void fireEvent.click(within(mapRow("mine")).getByRole("button", { name: "Builder" })))
    await waitFor(() => expect(within(mapRow("mine")).getByRole("alert").textContent).toBe("the daemon refused it"))
  })

  test("Add a fallback map is its own press and opens the new map's form", async () => {
    const view = hosted(async () => null)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Add a fallback map" })))
    expect(view.getByRole("group", { name: "New fallback map" })).not.toBeNull()
  })
})
