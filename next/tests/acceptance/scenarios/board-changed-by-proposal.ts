import { expect } from "bun:test"

import { shownRegions, type Region } from "../../../packages/protocol/src/index"
import { homeOf } from "../../../packages/view/src/index"
import { CODE_FILES, CODE_FOLDER } from "../harness"
import type { Scenario } from "../scenario"
import { PERSON } from "../steps"

const RUNNING: Region = {
  id: "running",
  title: "Always running",
  area: { column: 1, row: 2, columns: 12, rows: 1 },
  component: "always-running",
  source: { name: "garden.running", params: {} },
}

export const boardChangedByProposal: Scenario = {
  name: "board-changed-by-proposal",
  proves: "Home's board is changed by proposing a region and keeping it; no code changes.",
  needs: ["state/state", "state/boot", "link/serve", "gardens/gardens", "gardens/boards"],
  waitsFor: [],
  daemons: "one",
  run: async (daemons) => {
    const home = daemons.daemon(0)
    const files = daemons.world(0).files
    const board = { kind: "home" } as const
    const homeBoard = async () => homeOf(await home.data())?.board ?? null
    const code = async () => Promise.all(CODE_FILES.map(async (path) => new TextDecoder().decode(await files.read(`${CODE_FOLDER}/${path}`))))
    const codeBefore = await code()
    const before = await homeBoard()
    expect(before?.template.regions.map((each) => each.id)).not.toContain(RUNNING.id)

    const proposed = await home.call("boards.propose", { board, edit: { kind: "add", region: RUNNING } }, PERSON)
    expect(proposed.kind).toBe("proposed")
    if (proposed.kind !== "proposed") return
    const pending = await homeBoard()
    expect(pending?.template.regions.map((each) => each.id)).not.toContain(RUNNING.id)
    expect(pending?.proposals.map((each) => each.id)).toEqual([proposed.proposal])
    expect(pending === null ? [] : shownRegions(pending).map((each) => each.id)).toContain(RUNNING.id)

    expect(await home.call("boards.keep", { board, proposal: proposed.proposal }, PERSON)).toEqual({ kind: "kept" })
    const kept = await homeBoard()
    expect(kept?.template.regions).toContainEqual(RUNNING)
    expect(kept?.proposals).toEqual([])
    expect(await home.call("boards.keep", { board, proposal: proposed.proposal }, PERSON)).toMatchObject({ kind: "refused" })
    expect(await code()).toEqual(codeBefore)
  },
}
