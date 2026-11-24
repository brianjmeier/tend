import { describe, expect, test } from "bun:test"

import { defineRole, done, refused, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import { RegionId, startedBy } from "../../../../packages/protocol/src/index"
import values from "../../../../toolkits/values/index"
import holds, { HELD, HOLD } from "./index"

const MINUTE = 60_000

const CANVAS = RegionId.spelled("canvas")

const role = (id: string, tools: readonly string[]) => defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" } })

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy")
  return tend.caller.who.tendy
}

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

type Planted = { readonly g: Garden; readonly lead: Tend; readonly fixer: Tend }

const planted = async (): Promise<Planted> => {
  const g = garden({ toolkits: [values, holds], roles: [role("lead", []), role("fixer", ["holds.merge"])] })
  const lead = g.wear("lead")
  const started = startedBy(await lead.start("fixer", "merge what the lead says", "inside"))
  if (started === null) throw new Error("the lead started no fixer")
  expect(whyOf(await lead.call("values.make", { name: HOLD, label: "Hold merges", control: "toggle", options: [], setting: "on", setBy: "person", region: CANVAS }))).toBe("done")
  return { g, lead, fixer: g.tendOf(started) }
}

const turnOff = (g: Garden, lead: Tend): Promise<Answer> => g.pressOn(tendyOf(lead), { region: CANVAS, at: 0, label: "Turn off", tool: "values.set", input: { name: HOLD, to: "off" } })

describe("holds, a toolkit of your own that reads a value its garden's Tendy made", () => {
  test("its supervisor refuses a merge while the value is on, and lets it through once the person sets it off", async () => {
    const { g, lead, fixer } = await planted()
    const held = await fixer.call("holds.merge", { pr: 7 })
    expect(whyOf(await turnOff(g, lead))).toBe("done")
    expect([held, await fixer.call("holds.merge", { pr: 7 })]).toEqual([refused("denied", `holds refused holds.merge: ${HELD}`), done("merged", 7)])
  })

  test("a value the Fixer made off itself does not let a merge through: only the person's setting does", async () => {
    const g = garden({ toolkits: [values, holds], roles: [role("fixer", ["holds.merge"])] })
    const fixer = g.wear("fixer")
    await fixer.call("values.make", { name: HOLD, label: "Hold merges", control: "toggle", options: [], setting: "off", setBy: "person", region: CANVAS })
    const madeOff = await fixer.call("holds.merge", { pr: 7 })
    await g.pressOn(tendyOf(fixer), { region: CANVAS, at: 0, label: "Turn on", tool: "values.set", input: { name: HOLD, to: "on" } })
    await g.pressOn(tendyOf(fixer), { region: CANVAS, at: 0, label: "Turn off", tool: "values.set", input: { name: HOLD, to: "off" } })
    expect([madeOff, await fixer.call("holds.merge", { pr: 7 })]).toEqual([refused("denied", `holds refused holds.merge: ${HELD}`), done("merged", 7)])
  })

  test("a listener the Fixer wrote reads the same value, by calling values.read", async () => {
    const { g, lead, fixer } = await planted()
    const source = `async (tend) => (await tend.call("values.read", { name: "${HOLD}" })).done.setting`
    g.isolate.teach(source, async (tend) => {
      const read = await tend.call("values.read", { name: HOLD })
      return read.kind === "done" ? (read.done["setting"] ?? null) : null
    })
    const kept = `async (tend, setting) => (await tend.store.put("hold", setting)).kind`
    g.isolate.teach(kept, async (tend, args) => (await tend.store.put("hold", args[0] as Json)).kind)
    expect(await fixer.listen({ id: "hold", every: MINUTE, when: source, then: kept })).toEqual(done("listening", "hold"))
    await g.advance(MINUTE)
    await g.acted()
    const before = await fixer.store.get("hold")
    await turnOff(g, lead)
    await g.advance(MINUTE)
    await g.acted()
    expect([before, await fixer.store.get("hold")]).toEqual(["on", "off"])
  })
})
