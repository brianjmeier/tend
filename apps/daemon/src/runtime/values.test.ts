import { describe, expect, test } from "bun:test"

import { isRecord, RegionId, startedBy, type Answer, type Json, type TendyId } from "../../../../packages/protocol/src/index"
import { defineRole } from "../../../../packages/tend/src/role"
import { type Tend } from "../../../../packages/tend/src/tend"
import values from "../../../../toolkits/values/index"
import { keepingDaemon, type KeepingBench } from "./test-support/bench"

const CANVAS = RegionId.spelled("canvas")

const role = (id: string) => defineRole({ id, tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" } })

const HOLD = { name: "merge-hold", label: "Hold merges", control: "toggle", options: [], setting: "on", setBy: "person", region: CANVAS }

const TURN_OFF = { region: CANVAS, at: 0, label: "Turn off", tool: "values.set", input: { name: "merge-hold", to: "off" } }

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? (answer.refusal.why.split("\n\nNote: ")[0] ?? "") : answer.kind)

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy")
  return tend.caller.who.tendy
}

const nearestOf = (answer: Answer, field: string): Json => {
  const values = answer.kind === "done" ? answer.done["values"] : null
  const first = Array.isArray(values) ? values[0] : null
  return isRecord(first) ? ((first[field] as Json | undefined) ?? null) : whyOf(answer)
}

const settingOf = async (tend: Tend): Promise<Json> => nearestOf(await tend.call("values.read", { name: "merge-hold" }), "setting")

type Planted = { readonly b: KeepingBench; readonly lead: Tend; readonly fixer: TendyId }

const planted = async (): Promise<Planted> => {
  const b = await keepingDaemon([values], [role("lead"), role("fixer")])
  const lead = await b.wear("lead")
  const fixer = startedBy(await lead.start("fixer", "fix what the lead asks", "inside"))
  if (fixer === null) throw new Error("the lead started no fixer")
  return { b, lead, fixer }
}

describe("values on the daemon", () => {
  test("a Tendy restored from the archive, whose old card still shows a press, is refused for a name only the garden above holds, and the value above is unchanged", async () => {
    const { b, lead, fixer } = await planted()
    expect(whyOf(await (await b.tendOf(fixer)).call("values.make", HOLD))).toBe("done")
    expect(whyOf(await lead.end(fixer, "fixed"))).toBe("done")
    expect(whyOf(await lead.call("values.make", HOLD))).toBe("done")
    expect(whyOf(await b.restore(fixer))).toBe("done")
    const pressed = await b.pressOn(fixer, TURN_OFF)
    expect([whyOf(pressed), await settingOf(lead)]).toEqual(["no value is called merge-hold in this garden, so nothing was set", "on"])
  })

  test("when a Tendy ends, the values of its garden end with it, and the values of the garden above stay", async () => {
    const { b, lead, fixer } = await planted()
    await (await b.tendOf(fixer)).call("values.make", HOLD)
    await lead.call("values.make", { ...HOLD, name: "release-hold", label: "Hold releases" })
    const before = await b.keys("values")
    await lead.end(fixer, "fixed")
    expect([before, await b.keys("values")]).toEqual([[fixer, tendyOf(lead)].sort(), [tendyOf(lead)]])
  })

  for (const first of ["the refused make", "the drawn make"])
    test(`a make that cannot be drawn, at once with one that can, ${first} called first, leaves the values as if it were never called, and the other's answer is true`, async () => {
      const { b, lead } = await planted()
      const nowhere = () => lead.call("values.make", { ...HOLD, region: "nowhere" })
      const canvas = () => lead.call("values.make", HOLD)
      const [failed, kept] = first === "the refused make" ? await Promise.all([nowhere(), canvas()]) : await Promise.all([canvas(), nowhere()]).then(([drawn, refusedOne]) => [refusedOne, drawn])
      const read = await lead.call("values.read", { name: "merge-hold" })
      const shown = JSON.stringify((await b.drawnOn(tendyOf(lead))).filter((one) => one.region === CANVAS).at(-1)?.view ?? null)
      expect([failed!.kind, kept, nearestOf(read, "setting"), shown.includes('"label":"Turn off"')]).toEqual(["refused", { kind: "done", done: { made: "merge-hold", setting: "on", board: "drawn" } }, "on", true])
    })

  test("a remake into a region the board does not leave open is refused and changes nothing: the value keeps its label and region", async () => {
    const { lead } = await planted()
    await lead.call("values.make", HOLD)
    const remade = await lead.call("values.make", { ...HOLD, label: "Hold every merge", region: "nowhere" })
    const read = await lead.call("values.read", { name: "merge-hold" })
    const again = await lead.call("values.make", HOLD)
    expect([remade.kind, nearestOf(read, "label"), again]).toEqual(["refused", "Hold merges", { kind: "done", done: { remade: "merge-hold", setting: "on", board: "drawn" } }])
  })
})
