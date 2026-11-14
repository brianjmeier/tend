import { expect } from "bun:test"

import { HOME, RegionId, type Proposed, type Region, type View } from "../../../packages/protocol/src/index"
import { STOCKED } from "../code/roles/pantry"
import type { Scenario } from "../scenario"
import { PERSON, eventually, role } from "../steps"

const HOUR_MS = 3_600_000

const region = RegionId.spelled(STOCKED)

const stockedWords = (view: View | undefined): string | null => (view?.kind === "word" && view.words.startsWith("stocked at ") ? view.words : null)

const proposalOf = (answer: Proposed): string => {
  if (answer.kind === "refused") throw new Error(`boards.propose: ${answer.reasons.join(" ")}`)
  return answer.proposal
}

const pantryRegion: Region = {
  id: STOCKED,
  title: "Pantry",
  area: { column: 1, row: 2, columns: 12, rows: 1 },
  component: "drawn",
  source: { name: "garden.drawing", params: { drawing: STOCKED } },
}

export const codeTendyOnASchedule: Scenario = {
  name: "code-tendy-on-a-schedule",
  proves: "A Tendy in Home that runs code, not a program (Pantry), runs on its schedule and feeds a region of Home's board.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "sessions/code-tendies",
    "conversations/monitors",
    "gardens/gardens",
    "gardens/boards",
  ],
  daemons: "one",
  run: async (daemons) => {
    const home = daemons.daemon(0)
    const board = { kind: "home" } as const
    const proposed = await home.call("boards.propose", { board, edit: { kind: "add", region: pantryRegion } }, PERSON)
    expect(await home.call("boards.keep", { board, proposal: proposalOf(proposed) }, PERSON)).toEqual({ kind: "kept" })

    expect(await home.call("tendies.start", { role: role("pantry"), garden: HOME, machine: daemons.machine(0) }, PERSON)).toMatchObject({ kind: "done" })
    const tendies = await home.call("tendies.list", {}, PERSON)
    const pantry = tendies.find((tendy) => tendy.role === role("pantry"))
    expect(pantry?.garden).toBe(HOME)
    expect(daemons.program(0).launches()).toHaveLength(0)

    daemons.clock().advance(HOUR_MS)
    const first = await eventually(daemons, () => home.call("boards.drawn", { board }, PERSON), (drawn) => stockedWords(drawn[region]) !== null)
    const firstWords = stockedWords(first[region])
    expect(firstWords).not.toBeNull()

    daemons.clock().advance(HOUR_MS)
    const later = await eventually(daemons, () => home.call("boards.drawn", { board }, PERSON), (drawn) => stockedWords(drawn[region]) !== firstWords)
    expect(stockedWords(later[region])).not.toBeNull()
    expect(stockedWords(later[region])).not.toBe(firstWords)

    if (pantry === undefined) return
    const drawnBy = (await home.data()).drawn.filter((each) => each.region === region && each.by.kind === "tendy" && each.by.tendy === pantry.id)
    expect(drawnBy).toHaveLength(1)
  },
}
