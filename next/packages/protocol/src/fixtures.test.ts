import { describe, expect, test } from "bun:test"

import { answer, hand, refusalRecord } from "./answer"
import { answered, ask } from "./ask"
import { letter, thread } from "./comments"
import { decodeWith, isRecord, list, type Codec } from "./decode"
import { boardFilter, filter } from "./filters"
import { codeTendy, garden, gardenSuggestion, roleInfo, skill } from "./gardens"
import { landing, usageLimitNote } from "./landing"
import { machineLink, machineReports, memoryFloor, storageLine } from "./machines"
import { PROCEDURES, type ProcedureName } from "./procedures"
import { listedSetting, settingChoice } from "./settings"
import { holdLine, linkState, workState } from "./state"
import { fill, view } from "./view"
import { workflowShape } from "./workflows"

const fixture = async (name: string): Promise<unknown> => JSON.parse(await Bun.file(new URL(`../fixtures/${name}.json`, import.meta.url)).text())

const SHAPES: readonly (readonly [string, Codec<never>])[] = [
  ["answer", answer],
  ["hand", hand],
  ["refusal-record", refusalRecord],
  ["ask", ask],
  ["answered", answered],
  ["work-state", workState],
  ["link-state", linkState],
  ["hold-line", holdLine],
  ["landing", landing],
  ["usage-limit-note", usageLimitNote],
  ["listed-setting", listedSetting],
  ["setting-choice", settingChoice],
  ["thread", thread],
  ["letter", letter],
  ["view", view],
  ["fill", fill],
  ["garden", garden],
  ["garden-suggestion", gardenSuggestion],
  ["role-info", roleInfo],
  ["skill", skill],
  ["code-tendy", codeTendy],
  ["machine-link", machineLink],
  ["storage-line", storageLine],
  ["machine-reports", machineReports],
  ["memory-floor", memoryFloor],
  ["filter", filter],
  ["board-filter", boardFilter],
  ["workflow-shape", workflowShape],
] as never

const roundTrip = <T>(codec: Codec<T>, value: unknown): unknown => {
  const decoded = decodeWith(codec, value)
  if (decoded.kind === "refused") throw new Error(decoded.why)
  return codec.encode(decoded.value)
}

describe("every shape decodes its hand-written fixture and encodes it back to the same JSON", () => {
  for (const [name, codec] of SHAPES) {
    test(name, async () => {
      const values = await fixture(name)
      expect(roundTrip(list(codec), values)).toEqual(values as never)
    })
  }
})

describe("the procedures the gardens model adds", () => {
  const names = Object.keys(PROCEDURES) as ProcedureName[]

  test("each has a fixture input and a fixture answer, and nothing else does", async () => {
    const inputs = (await fixture("procedure-inputs")) as Record<string, unknown>
    const answers = (await fixture("procedure-answers")) as Record<string, unknown>
    expect(Object.keys(inputs).sort()).toEqual([...names].sort())
    expect(Object.keys(answers).sort()).toEqual([...names].sort())
  })

  test("each input and answer decodes and encodes back to the same JSON", async () => {
    const inputs = (await fixture("procedure-inputs")) as Record<string, unknown>
    const answers = (await fixture("procedure-answers")) as Record<string, unknown>
    names.forEach((name) => {
      const procedure = PROCEDURES[name] as unknown as { readonly input: Codec<unknown>; readonly answer: Codec<unknown> }
      expect([name, roundTrip(procedure.input, inputs[name])]).toEqual([name, inputs[name]])
      expect([name, roundTrip(procedure.answer, answers[name])]).toEqual([name, answers[name]])
    })
  })

  test("each input refuses a field it does not name", async () => {
    const inputs = (await fixture("procedure-inputs")) as Record<string, unknown>
    const kept = names.filter((name) => {
      const input = inputs[name]
      const procedure = PROCEDURES[name] as unknown as { readonly input: Codec<unknown> }
      return isRecord(input) && decodeWith(procedure.input, { ...input, stranger: 1 }).kind === "decoded"
    })
    expect(kept).toEqual([])
  })

  test("the names a role's procedures go by say role", () => {
    expect(names.filter((name) => name.startsWith("roles."))).toEqual(["roles.list", "roles.words"])
  })
})
