import { describe, expect, test } from "bun:test"

import { shortMachine, shortModel } from "./names"

describe("the short spellings", () => {
  test("a machine prints its host, never the user", () => {
    expect(shortMachine("brian@dev-brian")).toBe("dev-brian")
    expect(shortMachine("local")).toBe("local")
  })

  test("a model drops its route path and provider suffix", () => {
    expect(shortModel("moonshot/Kimi K3")).toBe("Kimi K3")
    expect(shortModel("openai/us/gpt-5.6-sol")).toBe("gpt-5.6-sol")
    expect(shortModel("litellm/openai/us/gpt-5.6-sol")).toBe("gpt-5.6-sol")
    expect(shortModel("GPT-5.6 Sol (litellm)")).toBe("GPT-5.6 Sol")
    expect(shortModel("GPT-5.6 Sol")).toBe("GPT-5.6 Sol")
  })

  /* Brian's own label (2026-09-23): a Kimi model on a regional endpoint.
     The control shows the model, never the region or the endpoint. */
  test("a model drops its region and the endpoint behind it", () => {
    expect(shortModel("Kimi K3 US Modal (litellm)")).toBe("Kimi K3")
    expect(shortModel("Kimi K3 EU")).toBe("Kimi K3")
    expect(shortModel("Kimi K3 APAC Modal Turbo")).toBe("Kimi K3")
    expect(shortModel("Claude Opus 5 us-east-1 (bedrock)")).toBe("Claude Opus 5")
    expect(shortModel("Gemini 3 Pro us-central1 (vertex)")).toBe("Gemini 3 Pro")
    expect(shortModel("GPT-5.5 ap-southeast-2")).toBe("GPT-5.5")
  })

  test("a word that only looks like a region is not one", () => {
    /* The preposition, a size, a hyphenated id: none of these is a region. */
    expect(shortModel("Kimi K3 in Modal")).toBe("Kimi K3 in Modal")
    expect(shortModel("Llama 4 70B Instruct")).toBe("Llama 4 70B Instruct")
    expect(shortModel("Qwen3-Coder-480B-A35B-Instruct-FP8")).toBe("Qwen3-Coder-480B-A35B-Instruct-FP8")
    /* A name that opens with its region has nothing else to print. */
    expect(shortModel("US Modal")).toBe("US Modal")
  })
})
