import { describe, expect, test } from "bun:test"

import { agentConfigurationOf } from "./agent-configuration"

const LADDER = { rungs: [{ program: "claude-code", account: "work" }], rules: { onWarning: "stay" as const, compactFromPercent: 20, returnOnReset: true, probes: [] } }

describe("the agent configuration a refused start waits on", () => {
  test("moves when the serving ladder or the accounts revision moves", () => {
    const at3 = { fallback: LADDER, accountsRevision: 3 }
    const at4 = { fallback: LADDER, accountsRevision: 4 }
    const unladdered = { fallback: null, accountsRevision: 3 }
    const before = agentConfigurationOf(at3)
    expect(before).not.toBeNull()
    expect(agentConfigurationOf({ ...at3 })).toBe(before)
    expect(agentConfigurationOf(at4)).not.toBe(before)
    expect(agentConfigurationOf(unladdered)).not.toBe(before)
  })

  test("is unknown on a daemon that does not say its accounts revision", () => {
    expect(agentConfigurationOf({ fallback: LADDER })).toBeNull()
  })
})
