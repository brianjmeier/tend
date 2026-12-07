import { describe, expect, test } from "bun:test"

import { TendyId, ToolkitId, type Hand } from "../../protocol/src/index"
import { done, refused } from "./answers"
import { asItsTendy, type ItsTendyWords } from "./tend"
import type { Tend } from "./tend"

const HOME = TendyId.spelled("t-juniper")
const MOSS = TendyId.spelled("t-moss")
const OWN = ToolkitId.spelled("databases")
const OTHER = ToolkitId.spelled("ledger")
const WORDS: ItsTendyWords = { byToolkit: "by a toolkit", undrawn: "undrawn" }
const PERSON = { kind: "person", who: { kind: "person" }, role: null, garden: HOME }

const asked = (madeBy: unknown): Promise<unknown> => asItsTendy({ caller: PERSON, madeBy } as unknown as Tend, WORDS, OWN, async (by: Hand) => done("by", by.kind === "tendy" ? by.tendy : by.kind))

describe("a call the person did not make by hand acts as the person only from the toolkit whose card stands for the person", () => {
  test("the person's own call and the toolkit's own offer act as the person; another toolkit's offer does not", async () => {
    expect([await asked({ kind: "caller" }), await asked({ kind: "offered", toolkit: OWN, by: MOSS }), await asked({ kind: "offered", toolkit: OTHER, by: MOSS })]).toEqual([done("by", "person"), done("by", "person"), refused("denied", "undrawn")] as never)
  })

  test("a listener's call, a written trigger and a hand-off never act as the person", async () => {
    const listened = await asked({ kind: "listener", listener: "l-1" })
    const written = await asked({ kind: "written", listener: "l-1" })
    const handed = await asked({ kind: "handed", toolkit: OWN, on: MOSS })
    expect([listened, written, handed]).toEqual([refused("denied", "by a toolkit"), refused("denied", "by a toolkit"), refused("denied", "by a toolkit")] as never)
  })

  test("a press acts as the Tendy that drew it, or as the person on the toolkit's own card", async () => {
    const pressed = (drawnBy: unknown) => asked({ kind: "pressed", pressed: { label: "Release", tool: "databases.releaseFor", input: {}, region: "canvas", drawnBy, at: "2026-12-07T12:00:00.000Z" } })
    expect([await pressed({ kind: "tendy", tendy: MOSS }), await pressed({ kind: "toolkit", toolkit: OWN }), await pressed({ kind: "toolkit", toolkit: OTHER })]).toEqual([done("by", MOSS), done("by", "person"), refused("denied", "undrawn")] as never)
  })
})
