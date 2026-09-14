import { describe, expect, test } from "bun:test"

import { shortMachine, shortModel } from "./names"

describe("the short spellings", () => {
  test("a machine prints its host, never the user", () => {
    expect(shortMachine("brian_theoai@dev-brian")).toBe("dev-brian")
    expect(shortMachine("local")).toBe("local")
  })

  test("a model drops its route path and provider suffix", () => {
    expect(shortModel("moonshot/Kimi K3")).toBe("Kimi K3")
    expect(shortModel("Kimi K3 US Modal (litellm)")).toBe("Kimi K3 US Modal")
    expect(shortModel("openai/us/gpt-5.6-sol")).toBe("gpt-5.6-sol")
    expect(shortModel("GPT-5.6 Sol")).toBe("GPT-5.6 Sol")
  })
})
