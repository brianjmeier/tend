import { describe, expect, test } from "bun:test"

import {
  compactOnTarget,
  HANDOFF_FROM_SOURCE,
  HANDOFF_REQUEST,
  handoffFromSourceOf,
  isWorthCompacting,
  returnMessageOf,
  takeoverMessageOf,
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
  labels: { source: "Claude Code · Opus 5.5", target: "Codex · GPT-5.5" },
  carried: { rows: 42, historyFile: "/state/tend-history.md", contextPercent: 40 },
  limit: { window: "five_hour", resetsAt: "2026-09-30T14:10:00Z", exhausted: isExhausted, detail: "Claude Code's five-hour limit" },
  rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] },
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
    const rules = { onWarning: "write-handoff-and-move", compactFromPercent: 20, returnOnReset: true, probes: [] } as const
    expect(await compactOnTarget.handOff(inputOf(false, { rules }), operations)).toBe("moved")
    expect(calls).toEqual([
      ["promptSource", HANDOFF_REQUEST],
      ["handOverInstead", handoffFromSourceOf(inputOf(false, { rules }), "source reply")],
    ])
  })

  test("a warned agent that writes no handoff hands the whole conversation over instead, and the lane says so", async () => {
    const { calls, operations } = recorded()
    const silent: HandoffOperations = { ...operations, promptSource: async (prompt) => { calls.push(["promptSource", prompt.message]); return "  " } }
    const rules = { onWarning: "write-handoff-and-move", compactFromPercent: 20, returnOnReset: true, probes: [] } as const
    expect(await compactOnTarget.handOff(inputOf(false, { rules }), silent)).toBe("moved")
    expect(calls.map(([name]) => name)).toEqual(["promptSource", "note", "handOverToTarget", "compactTarget"])
  })

  test("the compaction floor is the rules' own", async () => {
    const { calls, operations } = recorded()
    const rules = { onWarning: "stay", compactFromPercent: 50, returnOnReset: true, probes: [] } as const
    expect(await compactOnTarget.handOff(inputOf(true, { rules }), operations)).toBe("moved")
    expect(calls.map(([name]) => name)).toEqual(["handOverToTarget", "note"])
    expect(String(calls[1]![1])).toContain("under the 50% floor")
  })

  test("an exhaustion move's first prompt tells the target who it is, whom it takes over from, why, until when, and to carry on now", async () => {
    const { calls, operations } = recorded()
    await compactOnTarget.handOff(inputOf(true), operations)
    const [name, message] = calls[0] as [string, string]
    expect(name).toBe("handOverToTarget")
    expect(message).toStartWith("You are now Codex · GPT-5.5 taking over this conversation from Claude Code · Opus 5.5, which hit its five-hour usage limit until 2026-09-30 14:10 UTC.")
    expect(message).toContain("not yours")
    expect(message).toContain("carry on")
    expect(message).toContain("Background tasks or subagents the previous agent started ended with its process")
    expect(message).toContain("Tend moves you back to Claude Code · Opus 5.5 when its limit resets")
  })

  test("a limit with no known reset says it holds until it resets", () => {
    const limit = { window: "usage", exhausted: true, detail: "Pi's usage limit is reached." }
    expect(takeoverMessageOf(inputOf(true, { limit }))).toContain("which hit its usage limit until it resets.")
  })

  test("going home at the reset tells the agent it is itself again and that the fallback's background work ended", async () => {
    const { calls, operations } = recorded()
    const input = inputOf(false, { isReturning: true, labels: { source: "Pi · Opus 5.5", target: "Claude Code · Opus 5.5" } })
    await compactOnTarget.handOff(input, operations)
    expect(calls[0]).toEqual(["handOverToTarget", returnMessageOf(input)])
    expect(returnMessageOf(input)).toBe("You are Claude Code · Opus 5.5 again; its limit reset. Carry on where the conversation left off; background work started on Pi · Opus 5.5 ended with it.")
  })

  test("a warning handoff starts with who the target is, whom it takes over from, and until when", () => {
    const message = handoffFromSourceOf(inputOf(false), "the goal")
    expect(message).toBe(`You are now Codex · GPT-5.5 taking over this conversation from Claude Code · Opus 5.5, which nearly reached its five-hour usage limit until 2026-09-30 14:10 UTC. ${HANDOFF_FROM_SOURCE}\n\nthe goal`)
  })

  test("on exhaustion the target acknowledges the carried conversation, compacts, then takes the failed prompt again", async () => {
    const { calls, operations } = recorded()
    const failedPrompt = { message: "Fix the flaky test", attachments: [] }
    expect(await compactOnTarget.handOff(inputOf(true, { failedPrompt }), operations)).toBe("moved")
    expect(calls).toEqual([
      ["handOverToTarget", takeoverMessageOf(inputOf(true))],
      ["compactTarget"],
      ["promptTarget", failedPrompt],
    ])
  })

  test("with no failed prompt the target is left ready and waiting", async () => {
    const { calls, operations } = recorded()
    expect(await compactOnTarget.handOff(inputOf(true), operations)).toBe("moved")
    expect(calls).toEqual([["handOverToTarget", takeoverMessageOf(inputOf(true))], ["compactTarget"]])
  })

  test("a target that refuses to compact still takes the failed prompt, and the lane says why compaction was skipped", async () => {
    const { calls, operations } = recorded()
    const refusing: HandoffOperations = { ...operations, compactTarget: async () => { calls.push(["compactTarget"]); throw new Error("Nothing to compact (session too small)") } }
    const failedPrompt = { message: "Fix the flaky test" }
    expect(await compactOnTarget.handOff(inputOf(true, { failedPrompt }), refusing)).toBe("moved")
    expect(calls).toEqual([
      ["handOverToTarget", takeoverMessageOf(inputOf(true))],
      ["compactTarget"],
      ["note", "The target did not compact, so compaction was skipped: Nothing to compact (session too small)"],
      ["promptTarget", failedPrompt],
    ])
  })

  test("a conversation under the compaction floor, or of unknown fill, hands over and re-sends without compacting, and the lane says why", async () => {
    const failedPrompt = { message: "Fix the flaky test" }
    for (const contextPercent of [19, undefined]) {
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
    expect(calls).toEqual([["handOverToTarget", returnMessageOf(inputOf(false, { isReturning: true }))], ["compactTarget"]])
  })

  test("is one frozen shared instance named by its id", () => {
    expect(compactOnTarget.id).toBe("compact-on-target")
    expect(Object.isFrozen(compactOnTarget)).toBe(true)
  })
})

describe("isWorthCompacting", () => {
  test("a conversation is worth compacting from the floor up; under it, or of unknown fill, it is not", () => {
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
