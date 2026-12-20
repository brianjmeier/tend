import { describe, expect, test } from "bun:test";

import { shortModel } from "./model-names";

describe("a model's short name", () => {
  test("a model drops its route path and provider suffix", () => {
    expect(shortModel("moonshot/Kimi K3")).toBe("Kimi K3");
    expect(shortModel("openai/us/gpt-5.6-sol")).toBe("gpt-5.6-sol");
    expect(shortModel("litellm/openai/us/gpt-5.6-sol")).toBe("gpt-5.6-sol");
    expect(shortModel("GPT-5.6 Sol (litellm)")).toBe("GPT-5.6 Sol");
    expect(shortModel("GPT-5.6 Sol")).toBe("GPT-5.6 Sol");
  });

  test("a model drops its region and the endpoint behind it", () => {
    expect(shortModel("Kimi K3 US Modal (litellm)")).toBe("Kimi K3");
    expect(shortModel("Kimi K3 EU")).toBe("Kimi K3");
    expect(shortModel("Kimi K3 APAC Modal Turbo")).toBe("Kimi K3");
    expect(shortModel("Claude Opus 5 us-east-1 (bedrock)")).toBe(
      "Claude Opus 5",
    );
    expect(shortModel("Gemini 3 Pro us-central1 (vertex)")).toBe(
      "Gemini 3 Pro",
    );
    expect(shortModel("GPT-5.5 ap-southeast-2")).toBe("GPT-5.5");
  });

  test("a model drops a date stamp at its end, written whole or with dashes", () => {
    expect(shortModel("anthropic/claude-sonnet-4-5-20250929")).toBe(
      "claude-sonnet-4-5",
    );
    expect(shortModel("gpt-5.6-sol-2026-03-14")).toBe("gpt-5.6-sol");
    expect(shortModel("Claude Sonnet 4.5 20250929")).toBe("Claude Sonnet 4.5");
    expect(shortModel("Llama 4 70B")).toBe("Llama 4 70B");
    expect(shortModel("model-2026")).toBe("model-2026");
  });

  test("a word that only looks like a region is not one", () => {
    expect(shortModel("Kimi K3 in Modal")).toBe("Kimi K3 in Modal");
    expect(shortModel("Llama 4 70B Instruct")).toBe("Llama 4 70B Instruct");
    expect(shortModel("Qwen3-Coder-480B-A35B-Instruct-FP8")).toBe(
      "Qwen3-Coder-480B-A35B-Instruct-FP8",
    );
    expect(shortModel("US Modal")).toBe("US Modal");
  });
});
