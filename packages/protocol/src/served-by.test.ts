import { expect, test } from "bun:test";

import { servedBy } from "./served-by";

test.each([
  ["litellm/fireworks/global/kimi-k3", "Fireworks · Global"],
  ["litellm/openai/us/gpt-5.5", "OpenAI · US"],
  ["litellm/vertex_ai/europe-west4/gemini-3-pro", "Vertex AI · europe-west4"],
  ["litellm/openai/gpt-5-chat-latest", "OpenAI via LiteLLM · region unknown"],
  [
    "litellm/fireworks/accounts/fireworks/routers/kimi-k3-us",
    "Fireworks via LiteLLM · region unknown",
  ],
  ["litellm/us/openai/gpt-5.5", "OpenAI · US"],
  ["litellm/bedrock/eu/anthropic/claude-opus-5-5", "Amazon Bedrock · EU"],
  ["litellm/acme/global/model", "acme · Global"],
  [
    "openrouter/anthropic/claude-opus-5.5",
    "Anthropic via OpenRouter · region unknown",
  ],
  ["openrouter/meta-llama/llama-4:free", "OpenRouter"],
  ["litellm/team-a/gpt-5", "LiteLLM"],
  ["litellm/azure/swedencentral/gpt-5", "Azure via LiteLLM · region unknown"],
  ["fireworks/accounts/fireworks/models/kimi-k3", "Fireworks"],
  ["opencode-go/kimi-k3", "OpenCode Go"],
  ["claude-opus-5-6", null],
])(
  "%s is served by %p, and a region is only ever one its id names",
  (id, by) => {
    expect(servedBy(id)).toBe(by);
  },
);
