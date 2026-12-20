import { describe, expect, test } from "bun:test";

import { itemRef, servedOf, WindowName, type ProgramEvent } from "../index";
import { DECLINED, following, refusalOf, translate } from "./translate";

const SESSION = "88b175ca-4797-491f-b73c-ddc14f0c5119";
const SERVER = "tend_0123456789abcdef";

const update = (change: Record<string, unknown>): string =>
  JSON.stringify({
    jsonrpc: "2.0",
    method: "session/update",
    params: { sessionId: SESSION, update: change },
  });

const answered = (result: Record<string, unknown>, id = 4): string =>
  JSON.stringify({ jsonrpc: "2.0", id, result });

describe("each line Antigravity writes, read alone", () => {
  test("translates message and thought chunks with messageId", () => {
    const thought = itemRef("step-1.thinking");
    const message = itemRef("step-5.message");
    expect(
      translate(
        update({
          sessionUpdate: "agent_thought_chunk",
          messageId: "step-1",
          content: { type: "text", text: "planning" },
        }),
      ),
    ).toEqual([
      { kind: "item-opened", item: thought, what: { kind: "thinking" } },
      { kind: "text-delta", item: thought, text: "planning" },
    ]);
    expect(
      translate(
        update({
          sessionUpdate: "agent_message_chunk",
          messageId: "step-5",
          content: { type: "text", text: "hello" },
        }),
      ),
    ).toEqual([
      { kind: "item-opened", item: message, what: { kind: "message" } },
      { kind: "text-delta", item: message, text: "hello" },
    ]);
  });

  test("translates run_command tool_call and tool_call_update, closing non-zero exit as failed", () => {
    const id = "call_8131539003722009428";
    const opened = update({
      sessionUpdate: "tool_call",
      toolCallId: id,
      name: "run_command",
      args: { CommandLine: "true", WaitMsBeforeAsync: 5000 },
      status: "in_progress",
      kind: "execute",
      title: "true",
      rawInput: { CommandLine: "true", WaitMsBeforeAsync: 5000 },
    });
    expect(translate(opened)).toEqual([
      {
        kind: "item-opened",
        item: itemRef(id),
        what: {
          kind: "call",
          does: "shell",
          name: "run_command",
          title: "run_command",
          gist: "true",
        },
      },
      {
        kind: "tool-input",
        item: itemRef(id),
        input: { CommandLine: "true", WaitMsBeforeAsync: 5000 },
      },
    ]);

    const done = update({
      sessionUpdate: "tool_call_update",
      toolCallId: id,
      name: "run_command",
      status: "completed",
      kind: "execute",
      title: "true",
      rawInput: { CommandLine: "true", WaitMsBeforeAsync: 5000 },
      rawOutput: { output: "Command exited with code 0.", exit_code: 0 },
      content: [
        {
          type: "content",
          content: { type: "text", text: "Command exited with code 0." },
        },
      ],
    });
    expect(translate(done).at(-1)).toEqual({
      kind: "item-closed",
      item: itemRef(id),
      outcome: { kind: "done" },
    });

    const failed = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_fail",
      name: "run_command",
      status: "completed",
      kind: "execute",
      title: "false",
      rawInput: { CommandLine: "false" },
      rawOutput: { output: "Command exited with code 1.", exit_code: 1 },
    });
    expect(translate(failed).at(-1)).toEqual({
      kind: "item-closed",
      item: itemRef("call_fail"),
      outcome: { kind: "failed", why: "`false` exited 1" },
    });
  });

  test("extracts file edits directly from ACP diff content blocks without touching disk", () => {
    const edited = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_edit",
      name: "edit_file",
      status: "completed",
      kind: "edit",
      rawInput: {
        Path: "/work/hello.txt",
        Target: "hello world",
        Replacement: "hello tend",
      },
      rawOutput: {},
      content: [
        {
          type: "diff",
          path: "/work/hello.txt",
          oldText: "hello world\n",
          newText: "hello tend\n",
        },
      ],
    });
    const events = translate(edited);
    expect(events).toContainEqual({
      kind: "tool-edits",
      item: itemRef("call_edit"),
      edits: [
        {
          kind: "unnumbered",
          path: "/work/hello.txt",
          diff: "-hello world\n+hello tend",
        },
      ],
    });
    expect(events.at(-1)).toEqual({
      kind: "item-closed",
      item: itemRef("call_edit"),
      outcome: { kind: "done" },
    });
  });

  test("recognizes Tend's own eager and proxied MCP calls and external MCP calls", () => {
    const eager = update({
      sessionUpdate: "tool_call",
      toolCallId: "call_own",
      name: `mcp_${SERVER}_ping`,
      status: "in_progress",
      kind: "other",
      title: `Run mcp_${SERVER}_ping`,
      rawInput: { value: 1 },
    });
    expect(translate(eager)[0]).toEqual({
      kind: "item-opened",
      item: itemRef("call_own"),
      what: { kind: "tool", tool: "ping" },
    });

    const proxied = update({
      sessionUpdate: "tool_call",
      toolCallId: "call_proxy",
      name: "call_mcp_tool",
      status: "in_progress",
      kind: "other",
      rawInput: {
        ServerName: SERVER,
        ToolName: "shelf_put",
        Arguments: { item: "jar" },
      },
    });
    expect(translate(proxied)[0]).toEqual({
      kind: "item-opened",
      item: itemRef("call_proxy"),
      what: { kind: "tool", tool: "shelf_put" },
    });

    const external = update({
      sessionUpdate: "tool_call",
      toolCallId: "call_ext",
      name: "call_mcp_tool",
      status: "in_progress",
      kind: "other",
      rawInput: {
        ServerName: "linear",
        ToolName: "list_issues",
        Arguments: { team: "core" },
      },
    });
    expect(translate(external)[0]).toEqual({
      kind: "item-opened",
      item: itemRef("call_ext"),
      what: {
        kind: "call",
        does: "mcp",
        name: "mcp__linear__list_issues",
        title: "linear · list_issues",
        gist: "core",
      },
    });
    const named = update({
      sessionUpdate: "tool_call",
      toolCallId: "call_named",
      name: "mcp_linear_search",
      status: "in_progress",
      kind: "other",
      rawInput: { team: "core" },
    });
    expect(
      [translate(external)[0], translate(named)[0]].map((event) =>
        event?.kind === "item-opened" && event.what.kind === "call"
          ? servedOf(event.what.name)
          : null,
      ),
    ).toEqual([
      { server: "linear", tool: "list_issues" },
      { server: "linear", tool: "search" },
    ]);
  });

  test("recognizes SKILL.md reads as skill calls, usage_update as context facts, and prompt answers as usage + turn-ended", () => {
    const skillRead = update({
      sessionUpdate: "tool_call",
      toolCallId: "call_skill",
      name: "read_file",
      kind: "read",
      status: "in_progress",
      rawInput: { Path: "/runs/skills/tdd/SKILL.md" },
    });
    expect(translate(skillRead)[0]).toEqual({
      kind: "item-opened",
      item: itemRef("call_skill"),
      what: {
        kind: "call",
        does: "skill",
        name: "read_file",
        title: "read_file",
        gist: "tdd",
      },
    });

    expect(
      translate(
        update({ sessionUpdate: "usage_update", used: 10893, size: 1048576 }),
      ),
    ).toEqual([
      {
        kind: "facts",
        facts: [
          {
            id: "context",
            label: "context",
            value: "10.9k / 1M (1%)",
            gauge: { used: 10_893, size: 1_048_576, percent: 1 },
          },
        ],
      },
    ]);

    expect(
      translate(
        answered({
          stopReason: "end_turn",
          usage: { inputTokens: 15117, outputTokens: 244 },
        }),
      ),
    ).toEqual([
      { kind: "usage", inputTokens: 15117, outputTokens: 244 },
      { kind: "turn-ended" },
    ]);
    expect(translate(answered({ stopReason: "refusal" }))).toEqual([
      {
        kind: "model-refused",
        refusal: { kind: "content-refused" },
        said: null,
      },
      { kind: "turn-ended" },
    ]);
  });

  test("classifies Antigravity errors into Tend model refusals", () => {
    expect(refusalOf(-32000, "Authentication required")).toEqual({
      kind: "signed-out",
    });
    expect(refusalOf(-32603, "SUBSCRIPTION_REQUIRED: upgrade plan")).toEqual({
      kind: "spent",
      window: WindowName.spelled("usage"),
      resets: null,
      reason: "SUBSCRIPTION_REQUIRED: upgrade plan",
    });
    expect(refusalOf(-32603, "429 RESOURCE_EXHAUSTED")).toEqual({
      kind: "rate-limited",
      resets: null,
    });
    expect(refusalOf(-32603, "529 overloaded")).toEqual({ kind: "overloaded" });
    expect(refusalOf(-32603, "503 Service Unavailable")).toEqual({
      kind: "server-error",
    });
    expect(refusalOf(-32603, "Something unexpected")).toBeNull();
  });

  test("reads the same on a second pass after other frames", () => {
    const sample = [
      update({
        sessionUpdate: "agent_thought_chunk",
        messageId: "s1",
        content: { type: "text", text: "ok" },
      }),
      update({
        sessionUpdate: "agent_message_chunk",
        messageId: "s2",
        content: { type: "text", text: "done" },
      }),
      update({ sessionUpdate: "usage_update", used: 500, size: 1000000 }),
      answered({
        stopReason: "end_turn",
        usage: { inputTokens: 10, outputTokens: 5 },
      }),
    ];
    const first = sample.map(translate);
    expect([...sample].reverse().map(translate).reverse()).toEqual(first);
  });
});

describe("lines followed in Running order", () => {
  const heard = (lines: readonly string[]): readonly ProgramEvent[] => {
    const follow = following(SERVER);
    follow.turnStarted();
    return lines.flatMap((line) => follow.heard(line));
  };

  test("closes open thinking and message items before the next item or turn end, and marks declined tools blocked", () => {
    const follow = following(SERVER);
    follow.turnStarted();
    const events: ProgramEvent[] = [];
    events.push(
      ...follow.heard(
        update({
          sessionUpdate: "agent_thought_chunk",
          messageId: "s1",
          content: { type: "text", text: "thinking" },
        }),
      ),
    );
    events.push(
      ...follow.heard(
        update({
          sessionUpdate: "tool_call",
          toolCallId: "call_1",
          name: "run_command",
          kind: "execute",
          status: "in_progress",
          rawInput: { CommandLine: "true" },
        }),
      ),
    );
    follow.declined("call_1");
    events.push(
      ...follow.heard(
        update({
          sessionUpdate: "tool_call_update",
          toolCallId: "call_1",
          name: "run_command",
          kind: "execute",
          status: "failed",
          rawOutput: { error: "denied" },
        }),
      ),
    );
    events.push(
      ...follow.heard(
        update({
          sessionUpdate: "agent_message_chunk",
          messageId: "s2",
          content: { type: "text", text: "blocked" },
        }),
      ),
    );
    events.push(
      ...follow.heard(
        answered({
          stopReason: "end_turn",
          usage: { inputTokens: 50, outputTokens: 10 },
        }),
      ),
    );

    expect(events.filter((e) => e.kind === "item-closed")).toEqual([
      {
        kind: "item-closed",
        item: itemRef("s1.thinking"),
        outcome: { kind: "done" },
      },
      {
        kind: "item-closed",
        item: itemRef("call_1"),
        outcome: { kind: "blocked", why: DECLINED },
      },
      {
        kind: "item-closed",
        item: itemRef("s2.message"),
        outcome: { kind: "done" },
      },
    ]);
  });

  test("closes open items as stopped on cancelled turn and emits model-refused on failedTurn", () => {
    const cancelled = heard([
      update({
        sessionUpdate: "tool_call",
        toolCallId: "call_x",
        name: "run_command",
        kind: "execute",
        status: "in_progress",
        rawInput: { CommandLine: "sleep 5" },
      }),
      answered({
        stopReason: "cancelled",
        usage: { inputTokens: 0, outputTokens: 0 },
      }),
    ]);
    expect(cancelled.filter((e) => e.kind === "item-closed")).toEqual([
      {
        kind: "item-closed",
        item: itemRef("call_x"),
        outcome: { kind: "stopped" },
      },
    ]);

    const follow = following(SERVER);
    follow.turnStarted();
    const failed = follow.failedTurn(-32000, "Authentication required");
    expect(failed.map((e) => e.kind)).toEqual([
      "model-refused",
      "item-opened",
      "text-delta",
      "item-closed",
      "turn-ended",
    ]);
    expect(failed[0]).toEqual({
      kind: "model-refused",
      refusal: { kind: "signed-out" },
      said: "Authentication required",
    });
  });
});
