import { expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../world/src/fake";
import { ADAPTERS } from "./adapters";

const manyOf = (kind: "pi" | "opencode") => {
  const { providers } = ADAPTERS[kind].auth;
  if (providers.kind !== "many") throw new Error(`${kind} has one provider`);
  return providers;
};
const PI = manyOf("pi");
const OPENCODE = manyOf("opencode");

const worldWith = async (files: Readonly<Record<string, unknown>>) => {
  const w = fakeWorld(FAKE_START);
  w.env.set("HOME", "/Users/ana");
  for (const [path, value] of Object.entries(files))
    await w.files.writeAtomic(
      `/Users/ana/${path}`,
      new TextEncoder().encode(JSON.stringify(value)),
    );
  return w.world;
};

test("Pi and OpenCode each say how they are signed in to every provider, and never the credential", async () => {
  const world = await worldWith({
    ".pi/agent/auth.json": {
      "openai-codex": { type: "oauth", access: "private" },
      "opencode-go": { type: "api_key", key: "private" },
      odd: "private",
    },
    ".pi/agent/models.json": {
      providers: { litellm: { apiKey: "!find-key" }, ollama: {} },
    },
    ".local/share/opencode/auth.json": {
      openai: { type: "oauth", access: "private" },
      "opencode-go": { type: "api", key: "private" },
    },
  });
  const pi = Object.fromEntries(await PI.signIns(world));
  const opencode = Object.fromEntries(await OPENCODE.signIns(world));
  expect(pi).toEqual({
    litellm: "key",
    "openai-codex": "signIn",
    "opencode-go": "key",
    odd: "unknown",
  });
  expect(opencode).toEqual({ openai: "signIn", "opencode-go": "key" });
});

test("a machine where neither program ever signed in lists nothing", async () => {
  const world = await worldWith({});
  expect([
    (await PI.signIns(world)).size,
    (await OPENCODE.signIns(world)).size,
  ]).toEqual([0, 0]);
});

test("Claude Code has one provider, a folder for each sign-in and keys for the address asked, and is billed by whoever manages it", async () => {
  const { auth } = ADAPTERS["claude-code"];
  const { keys } = auth;
  if (keys?.taken.kind !== "asked") throw new Error("asks for no address");
  const world = await worldWith({});
  expect([auth.providers.kind, auth.takes.kind]).toEqual(["one", "home"]);
  expect([
    auth.billing({}),
    auth.billing({ ANTHROPIC_BASE_URL: "https://eu.example.com" }),
  ]).toEqual(["subscription", "managed"]);
  const endpoints = await Promise.all(
    ["", "https://eu.example.com", "https://eu.example.com/v1", "nope"].map(
      (endpoint) => keys.endpoint(world, { provider: null, endpoint }),
    ),
  );
  expect(
    endpoints.map((one) => (one.kind === "endpoint" ? one.endpoint : null)),
  ).toEqual([
    "https://api.anthropic.com",
    "https://eu.example.com",
    null,
    null,
  ]);
});

test("Antigravity is one Google sign-in billed as a subscription, unless a key in its environment pays instead", () => {
  const { auth } = ADAPTERS.antigravity;
  expect([
    auth.providers.kind,
    auth.billing({}),
    auth.billing({ GEMINI_API_KEY: "made-up" }),
  ]).toEqual(["one", "subscription", "managed"]);
});
