import { expect, test } from "bun:test";

import { servedBy } from "./served-by";

test.each([
  ["litellm/fireworks/global/kimi-k3", "Fireworks · Global"],
  ["litellm/openai/us/gpt-5.5", "OpenAI · US"],
  ["litellm/vertex_ai/europe-west4/gemini-3-pro", "Vertex AI · europe-west4"],
  ["litellm/openai/gpt-5-chat-latest", "OpenAI · region not stated"],
  [
    "litellm/fireworks/accounts/fireworks/routers/kimi-k3-us",
    "Fireworks · region not stated",
  ],
  ["opencode-go/kimi-k3", "OpenCode Go"],
  ["claude-opus-5-6", null],
])(
  "%s is served by %p, and a region is only ever one its id names",
  (id, by) => {
    expect(servedBy(id)).toBe(by);
  },
);
