import { describe, expect, test } from "bun:test"

import { RegionId, TendyId, type Answer, type BoardViewing, type Hand } from "../../../../packages/protocol/src/index"
import type { Roster } from "../../../../packages/tend/src/ports"
import type { Tend } from "../../../../packages/tend/src/tend"
import { seqIds } from "../../../../packages/world/src/fake"
import { views, viewsToolkit, type Views } from "./views"

const home = TendyId.spelled("t-home")
const fern = TendyId.spelled("t-fern")
const moss = TendyId.spelled("t-moss")
const sorrel = TendyId.spelled("t-sorrel")

const entry = (id: TendyId, parent: TendyId | null) => ({ id, name: id, role: "gardener", parent, machine: "here", helping: null, turns: 0, result: null })

const ROSTER = { entries: [entry(home, null), entry(fern, home), entry(moss, home), entry(sorrel, moss)] } as unknown as Roster

const by = (tendy: TendyId): Tend => ({ caller: { kind: "tendy", who: { kind: "tendy", tendy }, role: "gardener", garden: tendy }, roster: () => ROSTER }) as never

const held = (): { readonly shown: Views; readonly touches: number[]; readonly call: (tend: Tend, input: BoardViewing) => Promise<Answer> } => {
  const touches: number[] = []
  const shown = views(seqIds(), () => touches.push(touches.length))
  const tool = viewsToolkit(() => shown).tools["view"]
  if (tool === undefined) throw new Error("no view tool")
  return { shown, touches, call: (tend, input) => tool.call(tend, input as never) }
}

const PERSON: Hand = { kind: "person" }

const PLAN = RegionId.spelled("plan")

describe("board.view, the one tool for what the person sees of a board", () => {
  test("is the board toolkit's view tool, derived from the boards.view procedure", () => {
    const toolkit = viewsToolkit(() => views(seqIds(), () => {}))
    expect([String(toolkit.id), Object.keys(toolkit.tools)]).toEqual(["board", ["view"]])
  })

  test("a Tendy's call keeps the view it asked for its own board, by it, and the person's press keeps theirs over it, each a new view the window has not shown", async () => {
    const { shown, touches, call } = held()
    const asked = await call(by(fern), { garden: fern, view: { kind: "bring", region: PLAN } })
    const tendy = shown.asked()
    shown.ask(fern, { kind: "zoom", percent: 150 }, PERSON)
    expect([asked.kind, tendy, shown.asked(), touches.length]).toEqual([
      "done",
      [{ garden: fern, view: { kind: "bring", region: PLAN }, id: "id-1", by: { kind: "tendy", tendy: fern } }],
      [{ garden: fern, view: { kind: "zoom", percent: 150 }, id: "id-2", by: PERSON }],
      2,
    ])
  })

  test("a Tendy moves the view of a board in its reach only, and a refused call keeps nothing", async () => {
    const { shown, call } = held()
    const answer = await call(by(fern), { garden: sorrel, view: { kind: "fit" } })
    expect([answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind, shown.asked()]).toEqual(["denied", []])
  })
})
