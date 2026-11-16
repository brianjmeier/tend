import { describe, expect, test } from "bun:test"

import { answer, hand, refusalRecord } from "./answer"
import { answered, ask } from "./ask"
import { letter, thread } from "./comments"
import { decodeWith, isRecord, list, type Decoder } from "./decode"
import { boardFilter, filter } from "./filters"
import { archivedLine, roleInfo, skill, tendyLine } from "./tendies"
import { daemonReport, health } from "./health"
import { landing, usageLimitNote } from "./landing"
import { machineLink, machineReports, memoryFloor, storageLine } from "./machines"
import { PROCEDURES, type ProcedureName } from "./procedures"
import { listedSetting, settingChoice } from "./settings"
import { holdLine, linkState, workState } from "./state"
import { cursor, personLine, transcriptPage, transcriptRow } from "./transcript"
import { fill, view } from "./view"
import { workflowShape } from "./workflows"

const fixture = async (name: string): Promise<unknown> => JSON.parse(await Bun.file(new URL(`../fixtures/${name}.json`, import.meta.url)).text())

const SHAPES: readonly (readonly [string, Decoder<never>])[] = [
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
  ["role-info", roleInfo],
  ["skill", skill],
  ["tendy-line", tendyLine],
  ["archived-line", archivedLine],
  ["machine-link", machineLink],
  ["health", health],
  ["daemon-report", daemonReport],
  ["storage-line", storageLine],
  ["machine-reports", machineReports],
  ["memory-floor", memoryFloor],
  ["filter", filter],
  ["board-filter", boardFilter],
  ["workflow-shape", workflowShape],
  ["transcript-row", transcriptRow],
  ["cursor", cursor],
  ["transcript-page", transcriptPage],
  ["person-line", personLine],
] as never

const sentAgain = <T>(decoder: Decoder<T>, value: unknown): unknown => {
  const decoded = decodeWith(decoder, value)
  if (decoded.kind === "refused") throw new Error(decoded.why)
  return JSON.parse(JSON.stringify(decoded.value))
}

describe("every shape decodes its hand-written fixture, and the decoded value serialises back to the same JSON", () => {
  for (const [name, decoder] of SHAPES) {
    test(name, async () => {
      const values = await fixture(name)
      expect(sentAgain(list(decoder), values)).toEqual(values as never)
    })
  }
})

describe("the procedures the Tendy model adds", () => {
  const names = Object.keys(PROCEDURES) as ProcedureName[]

  test("each has a fixture input and a fixture answer, and nothing else does", async () => {
    const inputs = (await fixture("procedure-inputs")) as Record<string, unknown>
    const answers = (await fixture("procedure-answers")) as Record<string, unknown>
    expect(Object.keys(inputs).sort()).toEqual([...names].sort())
    expect(Object.keys(answers).sort()).toEqual([...names].sort())
  })

  test("each input and answer decodes, and the decoded value serialises back to the same JSON", async () => {
    const inputs = (await fixture("procedure-inputs")) as Record<string, unknown>
    const answers = (await fixture("procedure-answers")) as Record<string, unknown>
    names.forEach((name) => {
      const procedure = PROCEDURES[name] as unknown as { readonly input: Decoder<unknown>; readonly answer: Decoder<unknown> }
      expect([name, sentAgain(procedure.input, inputs[name])]).toEqual([name, inputs[name]])
      expect([name, sentAgain(procedure.answer, answers[name])]).toEqual([name, answers[name]])
    })
  })

  test("each input refuses a field it does not name", async () => {
    const inputs = (await fixture("procedure-inputs")) as Record<string, unknown>
    const kept = names.filter((name) => {
      const input = inputs[name]
      const procedure = PROCEDURES[name] as unknown as { readonly input: Decoder<unknown> }
      return isRecord(input) && decodeWith(procedure.input, { ...input, stranger: 1 }).kind === "decoded"
    })
    expect(kept).toEqual([])
  })

  test("the names a role's procedures go by say role", () => {
    expect(names.filter((name) => name.startsWith("roles."))).toEqual(["roles.list", "roles.words"])
  })
})
