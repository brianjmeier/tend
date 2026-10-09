import { describe, expect, test } from "bun:test"

import type { GatedAsk, ProgramCall } from "../../../../packages/tend/src/program-calls"
import { answerGatedAsk, type GatedAskPorts } from "./gated-asks"

const shell = (subject: string): ProgramCall => ({ kind: "shell", tool: "execute", subject })
const edit = (subject: string): ProgramCall => ({ kind: "edit", tool: "edit", subject })

const world = (verdicts: Readonly<Record<string, "allowed" | "refused" | "unavailable">>) => {
  const judged: ProgramCall[] = []
  const answered: string[] = []
  const told: string[] = []
  const ports: GatedAskPorts = {
    judge: async (call) => {
      judged.push(call)
      const verdict = verdicts[call.subject] ?? "allowed"
      return { verdict, reason: `${verdict} ${call.subject}`, text: verdict === "allowed" ? "" : `PERMISSION_DENIED\nCall: ${call.tool} ${call.subject}`, stopsTurn: call.subject === "the fifth" }
    },
    answer: async (value) => { answered.push(value) },
    tell: async (text) => { told.push(text) },
  }
  return { ports, judged, answered, told }
}

describe("an ask the program raised before a tool call", () => {
  test("answered with the program's own allow when the gate allows every call it carries; the agent hears nothing", async () => {
    const { ports, answered, told } = world({})
    const ask: GatedAsk = { calls: [shell("bun test")], allow: "once", refuse: "reject" }
    await answerGatedAsk(ports, ask)
    expect(answered).toEqual(["once"])
    expect(told).toEqual([])
  })

  test("refused when the gate refuses any call it carries, and the agent hears the gate's words since the program drops them", async () => {
    const { ports, answered, told, judged } = world({ "/etc/hosts": "refused" })
    await answerGatedAsk(ports, { calls: [edit("/work/a.ts"), edit("/etc/hosts"), edit("/work/b.ts")], allow: "accept", refuse: "decline" })
    expect(judged.map((call) => call.subject)).toEqual(["/work/a.ts", "/etc/hosts"])
    expect(answered).toEqual(["decline"])
    expect(told).toEqual(["PERMISSION_DENIED\nCall: edit /etc/hosts"])
  })

  test("a refusal that stopped the turn is not spoken back, since that would start the next turn at once", async () => {
    const { ports, answered, told } = world({ "the fifth": "refused" })
    await answerGatedAsk(ports, { calls: [shell("the fifth")], allow: "once", refuse: "reject" })
    expect(answered).toEqual(["reject"])
    expect(told).toEqual([])
  })

  test("a checker that cannot answer refuses too", async () => {
    const { ports, answered, told } = world({ "curl x": "unavailable" })
    await answerGatedAsk(ports, { calls: [shell("curl x")], allow: "once", refuse: "reject" })
    expect(answered).toEqual(["reject"])
    expect(told).toHaveLength(1)
  })

  test("a judge that throws still refuses the ask, never leaves it allowed or hanging", async () => {
    const answered: string[] = []
    const told: string[] = []
    await answerGatedAsk({ judge: async () => { throw new Error("gate gone") }, answer: async (value) => { answered.push(value) }, tell: async (text) => { told.push(text) } }, { calls: [shell("ls")], allow: "once", refuse: "reject" })
    expect(answered).toEqual(["reject"])
    expect(told).toEqual(["PERMISSION_CHECKER_UNAVAILABLE\nTend could not judge this call, so it was refused: gate gone"])
  })
})
