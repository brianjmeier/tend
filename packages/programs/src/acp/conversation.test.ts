import { expect, test } from "bun:test";
import { FAKE_START, fakeWorld } from "../../../world/src/fake";
import { mintGroupId, type Exit } from "../../../world/src/index";
import { resumeToken, type HookCall } from "../index";
import { onlyUnshown } from "./asks";
import { conversation } from "./conversation";
import type { Follow } from "./translate";

const CALL = {
  tool: "shelf_put",
  input: {},
  call: "mcp",
  subject: "shelf_put {}",
  cwd: "/work",
} as const;

const SILENT: Follow = {
  heard: () => [],
  turnStarted: () => {},
  declined: () => {},
  failedTurn: () => [],
};

const HELPER = { command: "/helper", args: [], env: {} };

const answeredTo = async (
  read: HookCall,
): Promise<{ readonly picked: unknown; readonly asked: number }> => {
  const { clock } = fakeWorld(FAKE_START).world;
  const over = Promise.withResolvers<Exit>();
  const replied = Promise.withResolvers<string>();
  const output = new TransformStream<Uint8Array, Uint8Array>();
  const life = new AbortController();
  let asked = 0;
  const talk = conversation(
    {
      group: {
        id: mintGroupId(1, 1),
        wait: () => over.promise,
        kill: () => over.promise,
      },
      input: {
        write: async (bytes) =>
          replied.resolve(new TextDecoder().decode(bytes)),
        close: async () => {},
      },
      output: output.readable,
      errors: () => new Uint8Array(),
    },
    { guidance: "", toolsAt: "", mcp: HELPER, hook: HELPER },
    {
      clock,
      hook: HELPER,
      judge: async () => {
        asked += 1;
        return { kind: "allow" };
      },
      cwd: "/work",
    },
    {
      who: "A program",
      follow: SILENT,
      spellings: onlyUnshown("A program"),
      refusals: ["reject_once"],
      questionOf: () => ({ tool: "x", kind: "other", input: {}, cwd: "/work" }),
      hookCall: () => read,
      passes: () => false,
      compactPrompt: () => "",
    },
    life.signal,
  );
  talk.opened(resumeToken("session-1"));
  const writer = output.writable.getWriter();
  await writer.write(
    new TextEncoder().encode(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "session/request_permission",
        params: {
          sessionId: "session-1",
          toolCall: { toolCallId: "one" },
          options: [
            { optionId: "yes", kind: "allow_once" },
            { optionId: "no", kind: "reject_once" },
          ],
        },
      })}\n`,
    ),
  );
  const { result } = JSON.parse(await replied.promise) as {
    readonly result: { readonly outcome: { readonly optionId: string } };
  };
  over.resolve({ kind: "code", code: 0 });
  await writer.close();
  talk.end();
  return { picked: result.outcome.optionId, asked };
};

test("a program's own ask is allowed only for a call the gate was asked about", async () => {
  expect([
    await answeredTo({ kind: "call", call: CALL }),
    await answeredTo({ kind: "ours" }),
    await answeredTo({ kind: "unread", why: "not a call" }),
  ]).toEqual([
    { picked: "yes", asked: 1 },
    { picked: "no", asked: 0 },
    { picked: "no", asked: 0 },
  ]);
});
