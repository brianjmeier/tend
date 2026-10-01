import { describe, expect, test } from "bun:test"

import {
  COMPACTION_FLOOR_PERCENT,
  compactOnTarget,
  HANDOFF_ACKNOWLEDGEMENT,
  HANDOFF_FROM_SOURCE,
  HANDOFF_REQUEST,
  isWorthCompacting,
  UNWRITTEN_FALLBACK_RULES,
  type HandoffInput,
  type HandoffOperations,
  type HandoffStrategy,
} from "./index"

const recorded = () => {
  const calls: unknown[][] = []
  const files = new Map<string, string>()
  const operations: HandoffOperations = {
    promptSource: async (prompt) => { calls.push(["promptSource", prompt.message]); return "source reply" },
    handOverToTarget: async (prompt) => { calls.push(["handOverToTarget", prompt.message]); return "Ok" },
    handOverInstead: async (prompt) => { calls.push(["handOverInstead", prompt.message]); return "Ok" },
    promptTarget: async (prompt) => { calls.push(["promptTarget", prompt]); return "target reply" },
    compactTarget: async () => { calls.push(["compactTarget"]) },
    writeFile: async (name, text) => { calls.push(["writeFile", name]); files.set(name, text); return `/state/${name}` },
    readFile: async (name) => { calls.push(["readFile", name]); return files.get(name) ?? "" },
    note: (text) => { calls.push(["note", text]) },
  }
  return { calls, files, operations }
}

const inputOf = (isExhausted: boolean, extra: Partial<HandoffInput> = {}): HandoffInput => ({
  source: { program: "claude-code", model: { provider: "anthropic", modelId: "claude-opus-5-5" }, isExhausted },
  target: { program: "codex", effort: "high" },
  carried: { rows: 42, historyFile: "/state/tend-history.md", contextPercent: 40 },
  limit: { window: "five_hour", resetsAt: "2026-09-30T14:10:00Z", exhausted: isExhausted, detail: "Claude Code's five-hour limit" },
  rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true },
  ...extra,
})

describe("compactOnTarget", () => {
  test("on a warning the conversation stays and nothing is sent anywhere, when the rules say stay", async () => {
    const { calls, operations } = recorded()
    expect(await compactOnTarget.handOff(inputOf(false), operations)).toBe("stayed")
    expect(calls).toEqual([])
  })

  test("on a warning the rules move on, the warned agent writes the handoff and the target starts from it alone", async () => {
    const { calls, operations } = recorded()
    const rules = { onWarning: "write-handoff-and-move", compactFromPercent: 20, returnOnReset: true } as const
    expect(await compactOnTarget.handOff(inputOf(false, { rules }), operations)).toBe("moved")
    expect(calls).toEqual([
      ["promptSource", HANDOFF_REQUEST],
      ["handOverInstead", `${HANDOFF_FROM_SOURCE}\n\nsource reply`],
    ])
  })

  test("a warned agent that writes no handoff hands the whole conversation over instead, and the lane says so", async () => {
    const { calls, operations } = recorded()
    const silent: HandoffOperations = { ...operations, promptSource: async (prompt) => { calls.push(["promptSource", prompt.message]); return "  " } }
    const rules = { onWarning: "write-handoff-and-move", compactFromPercent: 20, returnOnReset: true } as const
    expect(await compactOnTarget.handOff(inputOf(false, { rules }), silent)).toBe("moved")
    expect(calls.map(([name]) => name)).toEqual(["promptSource", "note", "handOverToTarget", "compactTarget"])
  })

  test("the compaction floor is the rules' own", async () => {
    const { calls, operations } = recorded()
    const rules = { onWarning: "stay", compactFromPercent: 50, returnOnReset: true } as const
    expect(await compactOnTarget.handOff(inputOf(true, { rules }), operations)).toBe("moved")
    expect(calls.map(([name]) => name)).toEqual(["handOverToTarget", "note"])
    expect(String(calls[1]![1])).toContain("under the 50% floor")
  })

  test("on exhaustion the target acknowledges the carried conversation, compacts, then takes the failed prompt again", async () => {
    const { calls, operations } = recorded()
    const failedPrompt = { message: "Fix the flaky test", attachments: [] }
    expect(await compactOnTarget.handOff(inputOf(true, { failedPrompt }), operations)).toBe("moved")
    expect(calls).toEqual([
      ["handOverToTarget", HANDOFF_ACKNOWLEDGEMENT],
      ["compactTarget"],
      ["promptTarget", failedPrompt],
    ])
  })

  test("with no failed prompt the target is left ready and waiting", async () => {
    const { calls, operations } = recorded()
    expect(await compactOnTarget.handOff(inputOf(true), operations)).toBe("moved")
    expect(calls).toEqual([["handOverToTarget", HANDOFF_ACKNOWLEDGEMENT], ["compactTarget"]])
  })

  test("a target that refuses to compact still takes the failed prompt, and the lane says why compaction was skipped", async () => {
    const { calls, operations } = recorded()
    const refusing: HandoffOperations = { ...operations, compactTarget: async () => { calls.push(["compactTarget"]); throw new Error("Nothing to compact (session too small)") } }
    const failedPrompt = { message: "Fix the flaky test" }
    expect(await compactOnTarget.handOff(inputOf(true, { failedPrompt }), refusing)).toBe("moved")
    expect(calls).toEqual([
      ["handOverToTarget", HANDOFF_ACKNOWLEDGEMENT],
      ["compactTarget"],
      ["note", "The target did not compact, so compaction was skipped: Nothing to compact (session too small)"],
      ["promptTarget", failedPrompt],
    ])
  })

  test("a conversation under the compaction floor, or of unknown fill, hands over and re-sends without compacting, and the lane says why", async () => {
    const failedPrompt = { message: "Fix the flaky test" }
    for (const contextPercent of [COMPACTION_FLOOR_PERCENT - 1, undefined]) {
      const { calls, operations } = recorded()
      const carried = { rows: 3, historyFile: "/state/tend-history.md", ...(contextPercent === undefined ? {} : { contextPercent }) }
      expect(await compactOnTarget.handOff(inputOf(true, { failedPrompt, carried }), operations)).toBe("moved")
      expect(calls.map(([name]) => name)).toEqual(["handOverToTarget", "note", "promptTarget"])
      expect(String(calls[1]![1])).toContain("compaction was skipped")
    }
  })

  test("going back to an agent whose limit has reset hands the conversation over and compacts it there, with no prompt to re-send", async () => {
    const { calls, operations } = recorded()
    expect(await compactOnTarget.handOff(inputOf(false, { isReturning: true }), operations)).toBe("moved")
    expect(calls).toEqual([["handOverToTarget", HANDOFF_ACKNOWLEDGEMENT], ["compactTarget"]])
  })

  test("is one frozen shared instance named by its id", () => {
    expect(compactOnTarget.id).toBe("compact-on-target")
    expect(Object.isFrozen(compactOnTarget)).toBe(true)
  })
})

describe("isWorthCompacting", () => {
  test("a conversation is worth compacting from the floor up; under it, or of unknown fill, it is not", () => {
    expect(COMPACTION_FLOOR_PERCENT).toBe(20)
    expect(UNWRITTEN_FALLBACK_RULES).toEqual({ onWarning: "stay", compactFromPercent: COMPACTION_FLOOR_PERCENT, returnOnReset: true })
    expect(isWorthCompacting(undefined, 20)).toBe(false)
    expect(isWorthCompacting(0, 20)).toBe(false)
    expect(isWorthCompacting(19, 20)).toBe(false)
    expect(isWorthCompacting(20, 20)).toBe(true)
    expect(isWorthCompacting(100, 20)).toBe(true)
  })
})

test("a strategy of one's own can use the source while it still has capacity", async () => {
  const writeWhatMatters: HandoffStrategy = {
    id: "write-what-matters",
    handOff: async (input, operations) => {
      if (input.source.isExhausted) return compactOnTarget.handOff(input, operations)
      const path = await operations.writeFile("what-matters.md", "")
      await operations.promptSource({ message: `Write what matters so far to ${path}.` })
      await operations.promptTarget({ message: `Read ${path}, then carry on.` })
      return "moved"
    },
  }
  const { calls, operations } = recorded()
  expect(await writeWhatMatters.handOff(inputOf(false), operations)).toBe("moved")
  expect(calls).toEqual([
    ["writeFile", "what-matters.md"],
    ["promptSource", "Write what matters so far to /state/what-matters.md."],
    ["promptTarget", { message: "Read /state/what-matters.md, then carry on." }],
  ])
})
