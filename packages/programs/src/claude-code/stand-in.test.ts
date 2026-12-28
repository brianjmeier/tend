import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../lines";
import type { LaunchPlan } from "../index";
import { CLAUDE_CODE } from "./index";
import { helperEnv, launchArgs } from "./launch";

const STAND_IN = resolve(
  import.meta.dir,
  "../../../../tests/tracer/stand-in.ts",
);
const SERVER = "tend_0011223344556677";
const TOKEN = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const FAKE_MCP = `
const decoder = new TextDecoder()
let held = ""
for await (const chunk of Bun.stdin.stream()) {
  held += decoder.decode(chunk)
  let end = held.indexOf("\\n")
  while (end >= 0) {
    const message = JSON.parse(held.slice(0, end))
    held = held.slice(end + 1)
    end = held.indexOf("\\n")
    const answer = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\\n")
    if (message.method === "initialize") answer({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "0" } })
    if (message.method === "tools/list") answer({ tools: [{ name: "shelf_put", inputSchema: { type: "object" } }] })
    if (message.method === "tools/call") answer({ content: [{ type: "text", text: "shelved " + message.params.arguments.item + " as " + process.env.TEND_TENDY_TOKEN }], isError: false })
  }
}
`;

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0))
    await rm(folder, { recursive: true, force: true });
});

const planIn = (folder: string, server: string): LaunchPlan => ({
  cwd: folder,
  folder: `${folder}-run`,
  guidance: { items: [] },
  skills: [],
  route: {
    program: CLAUDE_CODE,
    credential: { kind: "own" },
    model: null,
    effort: null,
  },
  mcp: {
    command: process.execPath,
    args: [server],
    env: { TEND_TENDY_TOKEN: TOKEN },
  },
  hook: null,
  resume: null,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: `${folder}/run-1.env`,
  programTools: "all",
  project: null,
});

type Line = { readonly [key: string]: unknown };

const turnOf = async (said: string): Promise<readonly Line[]> => {
  const folder = await mkdtemp(`${tmpdir()}/tend-stand-in-`);
  folders.push(folder);
  const server = `${folder}/fake-mcp.ts`;
  await writeFile(server, FAKE_MCP);
  const plan = planIn(folder, server);
  folders.push(plan.folder);
  await mkdir(plan.folder);
  await writeFile(plan.valuesAt, helperEnv(plan.mcp.env));
  const child = Bun.spawn(
    [process.execPath, STAND_IN, ...launchArgs(plan, SERVER, null, [])],
    {
      cwd: folder,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "inherit",
      env: { PATH: process.env.PATH ?? "", TEND_TENDY_TOKEN: TOKEN },
    },
  );
  child.stdin.write(
    `${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: said }] } })}\n`,
  );
  child.stdin.write(
    `${JSON.stringify({ type: "control_request", request_id: "tend-stop-1", request: { subtype: "interrupt" } })}\n`,
  );
  child.stdin.end();
  const out: Line[] = [];
  for await (const line of lines(child.stdout))
    out.push(JSON.parse(line) as Line);
  expect(await child.exited).toBe(0);
  return out;
};

const shapeOf = (line: Line): string => {
  const content =
    (
      line.message as
        { readonly content?: readonly { readonly type: string }[] } | undefined
    )?.content ?? [];
  return [
    line.type,
    line.subtype ?? content.map((block) => block.type).join("+"),
  ].join(":");
};

const whole = (out: readonly Line[]): readonly Line[] =>
  out.filter((line) => line.type !== "stream_event");

const streamOf = (out: readonly Line[]): readonly string[] =>
  out.flatMap((line) => {
    if (line.type !== "stream_event") return [];
    const event = line.event as {
      readonly type: string;
      readonly delta?: { readonly text?: string; readonly thinking?: string };
    };
    return [
      event.delta === undefined
        ? event.type
        : `${event.type}:${event.delta.text ?? event.delta.thinking ?? ""}`,
    ];
  });

describe("the stand-in speaks Claude Code's lines", () => {
  test("one 'put jam on the shelf' turn, in order, thinking first and calling shelf_put through its MCP server", async () => {
    const all = await turnOf("put jam on the shelf");
    const out = whole(all);
    expect(out.map(shapeOf)).toEqual([
      "system:init",
      "user:text",
      "assistant:thinking",
      "assistant:tool_use",
      "user:tool_result",
      "assistant:text",
      "result:success",
      "control_response:",
    ]);
    const conversation = out[0]?.session_id;
    expect(typeof conversation).toBe("string");
    expect(
      all
        .filter((line) => line.type !== "control_response")
        .every((line) => line.session_id === conversation),
    ).toBe(true);
    expect(out[1]).toMatchObject({
      isReplay: true,
      message: { content: [{ type: "text", text: "put jam on the shelf" }] },
    });
    expect(out[2]).toMatchObject({
      message: {
        id: "msg_stand_in_1",
        content: [
          {
            type: "thinking",
            thinking: "Reading what was asked: put jam on the shelf",
          },
        ],
      },
    });
    expect(out[3]).toMatchObject({
      message: {
        content: [
          {
            type: "tool_use",
            name: `mcp__${SERVER}__shelf_put`,
            input: { item: "jam" },
          },
        ],
      },
    });
    expect(out[4]).toMatchObject({
      message: {
        content: [
          {
            type: "tool_result",
            is_error: false,
            content: [{ type: "text", text: `shelved jam as ${TOKEN}` }],
          },
        ],
      },
    });
    expect(out[5]).toMatchObject({
      message: {
        id: "msg_stand_in_2",
        content: [{ type: "text", text: "I put jam on the shelf." }],
      },
    });
    expect(out[7]).toEqual({
      type: "control_response",
      response: { subtype: "success", request_id: "tend-stop-1", response: {} },
    });
  });

  test("each part is streamed piece by piece before its whole block, as Claude Code does with partial messages", async () => {
    const out = await turnOf("hello");
    expect(streamOf(out)).toEqual([
      "message_start",
      "content_block_start",
      "content_block_delta:Reading ",
      "content_block_delta:what ",
      "content_block_delta:was ",
      "content_block_delta:asked: ",
      "content_block_delta:hello",
      "content_block_stop",
      "message_start",
      "content_block_start",
      "content_block_delta:I ",
      "content_block_delta:heard: ",
      "content_block_delta:hello",
      "content_block_stop",
    ]);
  });

  test("other words are replayed and answered with one line of text, and no tool", async () => {
    const out = whole(await turnOf("hello"));
    expect(out.map(shapeOf).slice(0, 5)).toEqual([
      "system:init",
      "user:text",
      "assistant:thinking",
      "assistant:text",
      "result:success",
    ]);
  });

  test("'wait in silence until stopped' stays in its turn and begins no answer, until an interrupt ends the turn", async () => {
    const all = await turnOf("wait in silence until stopped");
    expect(streamOf(all)).toEqual([]);
    expect(whole(all).map(shapeOf)).toEqual([
      "system:init",
      "user:text",
      "control_response:",
      "result:error_during_execution",
    ]);
  });

  test("'wait until stopped' stays in its turn, thinking, until an interrupt, which cuts its thinking short and ends the turn as Claude Code does", async () => {
    const all = await turnOf("wait until stopped");
    expect(streamOf(all)).toEqual([
      "message_start",
      "content_block_start",
      "content_block_delta:Waiting ",
      "content_block_delta:to ",
      "content_block_delta:be ",
      "content_block_delta:stopped.",
    ]);
    const out = whole(all);
    expect(out.map(shapeOf)).toEqual([
      "system:init",
      "user:text",
      "control_response:",
      "result:error_during_execution",
    ]);
    expect(out[3]).toMatchObject({
      is_error: true,
      session_id: out[0]?.session_id,
    });
  });
});
