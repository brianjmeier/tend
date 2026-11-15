import { describe, expect, test } from "bun:test"

import { defineRole, type Answer, type Json, type Tend } from "tend"
import { garden, type Garden } from "tend/testing"

import safetyRulesTool from "../../tools/safety-rules/index"
import tendyTool from "../../tools/tendy/index"
import safety from "./index"

const RULES_AT = "/home/permissions.json"
const PEERS = "tendy.peers"

const builder = defineRole({ id: "builder", tools: [PEERS, "tendy.start"], listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

const planted = (): { readonly g: Garden; readonly tend: Tend } => {
  const g = garden({ tools: [safetyRulesTool, tendyTool], roles: [safety, builder] })
  g.supervise(g.home, "safety")
  return { g, tend: g.wear("builder") }
}

const ruled = async (g: Garden, tend: Tend, file: Json): Promise<void> => {
  g.choose("safety-rules.rulesFile", RULES_AT)
  const env = tend.world.env as unknown as { set(name: string, value: string): void }
  env.set("HOME", "/Users/person")
  await tend.world.files.writeAtomic(RULES_AT, new TextEncoder().encode(JSON.stringify(file)))
}

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : `not refused: ${answer.kind}`)

describe("Safety, picked over a garden, judges each call of its Tendies by code alone", () => {
  test("it picks the safety-rules calls it judges with, supervises with three rules, wears no skill and starts no helper", () => {
    expect([safety.tools, safety.supervises.map((rule) => rule.id), safety.skills, safety.helpers, safety.supervisedBy, safety.template]).toEqual([
      ["safety-rules.decisions", "safety-rules.classify"],
      ["native-asks", "reviewers-by-hand", "shared-rules"],
      [],
      [],
      [],
      "blank",
    ] as never)
  })

  test("with no rules file chosen, a call is refused naming the setting", async () => {
    const { tend } = planted()
    expect(whyOf(await tend.call(PEERS, {}))).toBe("safety refused tendy.peers: set safety-rules.rulesFile in Home's settings: the shared rules file")
  })

  test("a call the shared rules allow runs, and one they leave to judgment is refused, saying no reviewer judges it yet", async () => {
    const { g, tend } = planted()
    await ruled(g, tend, { tend: { tend: { allow: [`${PEERS} *`] } } })
    const allowed = await tend.call(PEERS, {})
    const left = await tend.call("tendy.start", { role: "builder", brief: "build the shelf" })
    expect([allowed.kind, g.record().starts.length]).toEqual(["done", 0])
    expect(whyOf(left)).toContain("No reviewer judges such calls yet, so it is refused; a decision the person saves can cover it.")
  })

  test("a call the shared rules deny is refused in the rules' words", async () => {
    const { g, tend } = planted()
    await ruled(g, tend, { tend: { tend: { deny: [`${PEERS} *`] } } })
    expect(whyOf(await tend.call(PEERS, {}))).toStartWith("safety refused tendy.peers:")
  })
})
