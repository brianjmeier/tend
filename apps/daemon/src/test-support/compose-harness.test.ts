import { afterEach, expect, test } from "bun:test";
import type { World } from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { cleanupScratch, dataLinesOf, helperStandIn } from "./compose-harness";

afterEach(cleanupScratch);

test("a split UTF-8 character survives and complete lines arrive before a truncated final line is refused", async () => {
  const bytes = new TextEncoder().encode("·\nnext\nunfinished");
  const lines = dataLinesOf(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 1));
        controller.enqueue(bytes.slice(1));
        controller.close();
      },
    }),
  );
  try {
    expect(await lines.next()).toBe("·");
    expect(await lines.next()).toBe("next");
    await expect(lines.next()).rejects.toThrow("data stream ended");
  } finally {
    await lines.close();
  }
});

test("the daemon a test composes sees a home of its own and none of the shell's settings, asked one by one or all at once", () => {
  const shell: Readonly<Record<string, string>> = {
    PATH: "/usr/bin:/bin",
    HOME: "/people/fern",
    CLAUDE_CONFIG_DIR: "/people/fern/.claude",
    ANTHROPIC_BASE_URL: "http://localhost:1",
    ANTHROPIC_DEFAULT_OPUS_MODEL: "made-up",
    CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: "1",
    OPENAI_API_KEY: "made-up",
  };
  const started: World = {
    ...realWorld(),
    env: { vars: () => shell, var: (name) => shell[name] ?? null },
  };
  const { env } = helperStandIn(started);
  const all = env.vars();
  expect(Object.keys(all).sort()).toEqual(["HOME", "PATH"]);
  expect(all.HOME).not.toBe(shell.HOME);
  expect(
    [...Object.keys(shell), "NEVER_SET"].map((name) => env.var(name)),
  ).toEqual(
    [...Object.keys(shell), "NEVER_SET"].map((name) => all[name] ?? null),
  );
});
