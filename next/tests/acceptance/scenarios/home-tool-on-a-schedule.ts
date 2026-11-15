import { expect } from "bun:test"

import { decodeWith, json, list, struct, text, type Json, type Proposed, type Region } from "../../../packages/protocol/src/index"
import { homeOf } from "../../../packages/view/src/index"
import type { Scenario } from "../scenario"
import { PERSON, eventually } from "../steps"

const HOUR_MS = 3_600_000

const STOCKED = "pantry.stocked"

const proposalOf = (answer: Proposed): string => {
  if (answer.kind === "refused") throw new Error(`boards.propose: ${answer.reasons.join(" ")}`)
  return answer.proposal
}

const pantryRegion: Region = {
  id: "pantry",
  title: "Pantry",
  area: { column: 1, row: 2, columns: 12, rows: 1 },
  component: "bound-list",
  source: { name: STOCKED, params: {} },
}

const stocked = struct<{ readonly from: string; readonly items: readonly Json[] }>({ from: text, items: list(json) })

const jars = (value: Json | undefined): number => {
  const read = decodeWith(stocked, value ?? null)
  return read.kind === "decoded" ? read.value.items.length : 0
}

export const homeToolOnASchedule: Scenario = {
  name: "home-tool-on-a-schedule",
  proves: "A tool Home holds (the pantry) runs its listener on its schedule and feeds a region of Home's board by name, with no Tendy and no agent in the middle.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "runtime/listeners",
    "gardens/gardens",
    "gardens/boards",
  ],
  waitsFor: [],
  daemons: "one",
  run: async (daemons) => {
    const home = daemons.daemon(0)
    const board = { kind: "home" } as const
    const proposed = await home.call("boards.propose", { board, edit: { kind: "add", region: pantryRegion } }, PERSON)
    expect(await home.call("boards.keep", { board, proposal: proposalOf(proposed) }, PERSON)).toEqual({ kind: "kept" })
    const before = await home.call("tendies.list", {}, PERSON)

    daemons.clock().advance(HOUR_MS)
    const stockedOf = async () => (await home.call("tools.published", {}, PERSON)).find((one) => one.name === STOCKED)?.value
    expect(jars(await eventually(daemons, stockedOf, (value) => jars(value) === 1))).toBe(1)

    daemons.clock().advance(HOUR_MS)
    expect(jars(await eventually(daemons, stockedOf, (value) => jars(value) === 2))).toBe(2)

    const data = await home.data()
    expect(homeOf(data)?.board.template.regions).toContainEqual(pantryRegion)
    expect(data.published.map((one) => one.name)).toContain(STOCKED)
    expect(await home.call("tendies.list", {}, PERSON)).toEqual(before)
    expect(daemons.program(0).launches()).toHaveLength(0)
  },
}
