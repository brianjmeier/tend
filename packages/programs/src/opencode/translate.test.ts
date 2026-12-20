import { describe, expect, test } from "bun:test";

import { itemRef, type ProgramEvent } from "../index";
import { TAPE } from "./fixtures";
import { DECLINED, following, translate } from "./translate";

const OPENED = "ses_11110000000000tendfixture1";

const update = (change: Record<string, unknown>): string =>
  JSON.stringify({
    jsonrpc: "2.0",
    method: "session/update",
    params: { sessionId: OPENED, update: change },
  });

const MESSAGE = itemRef("msg_0aacc952c001XDoO0QYo1LLV4h.message");
const BASH = itemRef("call_fake_1");
const WRITE = itemRef("call_fake_w");

describe("each line OpenCode writes, read alone", () => {
  test("the reply's words open their message, named by OpenCode's message, and grow by each chunk as it is written", () => {
    expect(translate(TAPE.said)).toEqual([
      { kind: "item-opened", item: MESSAGE, what: { kind: "message" } },
      { kind: "text-delta", item: MESSAGE, text: "You said: " },
    ]);
    expect(translate(TAPE.saidMore)).toEqual([
      { kind: "item-opened", item: MESSAGE, what: { kind: "message" } },
      { kind: "text-delta", item: MESSAGE, text: "hello there" },
    ]);
  });

  test("a thought is thinking under its own name beside the message's words, and a chunk with no words, or no text, says nothing more than that it opened (hand-written: the tape holds no thought)", () => {
    const thought = itemRef("m1.thinking");
    expect(
      translate(
        update({
          sessionUpdate: "agent_thought_chunk",
          messageId: "m1",
          content: { type: "text", text: "hmm" },
        }),
      ),
    ).toEqual([
      { kind: "item-opened", item: thought, what: { kind: "thinking" } },
      { kind: "text-delta", item: thought, text: "hmm" },
    ]);
    expect(
      translate(
        update({
          sessionUpdate: "agent_thought_chunk",
          messageId: "m1",
          content: { type: "text", text: "" },
        }),
      ),
    ).toEqual([
      { kind: "item-opened", item: thought, what: { kind: "thinking" } },
    ]);
    expect(
      translate(
        update({
          sessionUpdate: "agent_message_chunk",
          messageId: "m1",
          content: { type: "image", mimeType: "image/png", data: "AA==" },
        }),
      ),
    ).toEqual([]);
  });

  test("the person's own words, replayed or echoed, are Tend's to show, not the program's", () => {
    expect(translate(TAPE.replayed)).toEqual([]);
  });

  test("a command opens as a shell call under the tool's name, takes its line as its gist once OpenCode says it, gives its arguments and its output as it grows, and closes done with its output whole", () => {
    expect(translate(TAPE.bashOpened)).toEqual([
      {
        kind: "item-opened",
        item: BASH,
        what: {
          kind: "call",
          does: "shell",
          name: "bash",
          title: "bash",
          gist: "",
        },
      },
      { kind: "tool-input", item: BASH, input: { cwd: "." } },
    ]);
    const input = { command: "printf hi", description: "Print hi", cwd: "." };
    expect(translate(TAPE.bashCommand)).toEqual([
      {
        kind: "item-opened",
        item: BASH,
        what: {
          kind: "call",
          does: "shell",
          name: "printf hi",
          title: "printf hi",
          gist: "printf hi",
        },
      },
      { kind: "tool-input", item: BASH, input },
    ]);
    expect(translate(TAPE.bashGrew)).toEqual([
      {
        kind: "item-opened",
        item: BASH,
        what: {
          kind: "call",
          does: "shell",
          name: "printf hi",
          title: "printf hi",
          gist: "printf hi",
        },
      },
      { kind: "tool-input", item: BASH, input },
      {
        kind: "tool-output",
        item: BASH,
        output: { kind: "whole", text: "hi" },
      },
    ]);
    expect(translate(TAPE.bashDone)).toEqual([
      {
        kind: "tool-output",
        item: BASH,
        output: { kind: "whole", text: "hi" },
      },
      { kind: "item-closed", item: BASH, outcome: { kind: "done" } },
    ]);
  });

  test("a file write opens as a write under its tool, its path becomes its gist and its arguments come when OpenCode says them, and its output closes it done", () => {
    expect(translate(TAPE.writeOpened)).toEqual([
      {
        kind: "item-opened",
        item: WRITE,
        what: {
          kind: "call",
          does: "write",
          name: "write",
          title: "write",
          gist: "",
        },
      },
    ]);
    expect(translate(TAPE.writeInput)).toEqual([
      {
        kind: "item-opened",
        item: WRITE,
        what: {
          kind: "call",
          does: "write",
          name: "write",
          title: "write",
          gist: "/work/app/note.txt",
        },
      },
      {
        kind: "tool-input",
        item: WRITE,
        input: { filePath: "/work/app/note.txt", content: "a note\n" },
      },
    ]);
    expect(translate(TAPE.writeDone)).toEqual([
      {
        kind: "tool-output",
        item: WRITE,
        output: { kind: "whole", text: "Wrote file successfully." },
      },
      { kind: "item-closed", item: WRITE, outcome: { kind: "done" } },
    ]);
  });

  test("a tool OpenCode says failed closes failed in its words; one cut off by a cancel closes stopped", () => {
    const rejected = translate(TAPE.rejected);
    expect(rejected.at(-1)).toEqual({
      kind: "item-closed",
      item: BASH,
      outcome: {
        kind: "failed",
        why: "The user rejected permission to use this specific tool call.",
      },
    });
    expect(translate(TAPE.aborted).at(-1)).toEqual({
      kind: "item-closed",
      item: BASH,
      outcome: { kind: "stopped" },
    });
  });

  test("a command that ran and exited non-zero closes failed though OpenCode says completed (hand-written from the tape's completed frame with another exit)", () => {
    const failing = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_2",
      status: "completed",
      title: "false",
      content: [{ type: "content", content: { type: "text", text: "" } }],
      rawOutput: {
        output: "",
        metadata: { output: "", exit: 1, truncated: false },
      },
    });
    expect(translate(failing).at(-1)).toEqual({
      kind: "item-closed",
      item: itemRef("call_2"),
      outcome: { kind: "failed", why: "`false` exited 1" },
    });
    const exitCode = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_2b",
      status: "completed",
      title: "false",
      rawOutput: { output: "", metadata: { exitCode: 7 } },
    });
    expect(translate(exitCode).at(-1)).toEqual({
      kind: "item-closed",
      item: itemRef("call_2b"),
      outcome: { kind: "failed", why: "`false` exited 7" },
    });
  });

  test("a 1.x command cut off by a cancel with null exit closes stopped", () => {
    const aborted = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_ab",
      status: "completed",
      title: "sleep 30",
      content: [
        {
          type: "content",
          content: { type: "text", text: "User aborted the command" },
        },
      ],
      rawOutput: {
        output: "User aborted the command",
        metadata: { exit: null },
      },
    });
    expect(translate(aborted).at(-1)).toEqual({
      kind: "item-closed",
      item: itemRef("call_ab"),
      outcome: { kind: "stopped" },
    });
  });

  test("2.x compaction updates translate into compacting, context-reset, and compaction-failed", () => {
    expect(
      translate(
        update({ sessionUpdate: "compaction_update", status: "in_progress" }),
      ),
    ).toEqual([{ kind: "compacting" }]);
    expect(
      translate(
        update({
          sessionUpdate: "compaction_update",
          status: "completed",
          summary: [{ type: "text", text: "Kept the plan." }],
        }),
      ),
    ).toEqual([{ kind: "context-reset", summary: "Kept the plan." }]);
    expect(
      translate(
        update({ sessionUpdate: "compaction_update", status: "completed" }),
      ),
    ).toEqual([{ kind: "context-reset", summary: null }]);
    expect(
      translate(
        update({ sessionUpdate: "compaction_update", status: "failed" }),
      ),
    ).toEqual([{ kind: "compaction-failed" }]);
    expect(
      translate(
        update({ sessionUpdate: "compaction_update", status: "cancelled" }),
      ),
    ).toEqual([{ kind: "compaction-failed" }]);
  });

  test("one of Tend's own tools is that tool, named without its server; a tool with no id is nothing (hand-written: the tape calls no MCP tool)", () => {
    const shelf = update({
      sessionUpdate: "tool_call",
      toolCallId: "call_3",
      title: "tend_0123456789abcdef_shelf_put",
      kind: "other",
      status: "pending",
      rawInput: {},
    });
    expect(translate(shelf)).toEqual([
      {
        kind: "item-opened",
        item: itemRef("call_3"),
        what: { kind: "tool", tool: "shelf_put" },
      },
    ]);
    expect(
      translate(
        update({ sessionUpdate: "tool_call", title: "bash", kind: "execute" }),
      ),
    ).toEqual([]);
  });

  test("OpenCode's skill tool, or its read of a skill's SKILL.md, opens a skill call named by the skill (hand-written: the tape loads no skill)", () => {
    const skill = translate(
      update({
        sessionUpdate: "tool_call",
        toolCallId: "call_s",
        title: "skill",
        kind: "other",
        status: "pending",
        rawInput: { name: "tdd" },
      }),
    )[0];
    const read = translate(
      update({
        sessionUpdate: "tool_call",
        toolCallId: "call_r",
        title: "read",
        kind: "read",
        status: "pending",
        rawInput: { filePath: "/w/skills/diagnose/SKILL.md" },
      }),
    )[0];
    expect([skill, read]).toEqual([
      {
        kind: "item-opened",
        item: itemRef("call_s"),
        what: {
          kind: "call",
          does: "skill",
          name: "skill",
          title: "skill",
          gist: "tdd",
        },
      },
      {
        kind: "item-opened",
        item: itemRef("call_r"),
        what: {
          kind: "call",
          does: "skill",
          name: "read",
          title: "read",
          gist: "diagnose",
        },
      },
    ]);
  });

  test("the turn's answer is its usage and its end; a refusal is the model refusing the content", () => {
    expect(translate(TAPE.answered)).toEqual([
      { kind: "usage", inputTokens: 120, outputTokens: 12 },
      { kind: "turn-ended" },
    ]);
    expect(translate(TAPE.cancelled)).toEqual([
      { kind: "usage", inputTokens: 0, outputTokens: 0 },
      { kind: "turn-ended" },
    ]);
    expect(
      translate(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 4,
          result: { stopReason: "refusal" },
        }),
      ),
    ).toEqual([
      {
        kind: "model-refused",
        refusal: { kind: "content-refused" },
        said: null,
      },
      { kind: "turn-ended" },
    ]);
  });

  test("what the contract has no event for yet reads as nothing: the settings, the handshake's answers, an ask, a line that is not JSON", () => {
    for (const line of [
      TAPE.configured,
      TAPE.initialized,
      TAPE.opened,
      TAPE.bashAsked,
      TAPE.fileAsked,
      TAPE.lost,
      "not json",
      "[]",
    ])
      expect(translate(line)).toEqual([]);
  });

  test("the commands OpenCode makes available are its list, each with its description (from opencode-transport.ts available_commands_update)", () => {
    expect(translate(TAPE.commands)).toEqual([
      {
        kind: "commands",
        commands: [
          {
            name: "customize-opencode",
            description:
              "Use ONLY when the user is editing or creating opencode's own configura",
            kind: "unsaid",
          },
          {
            name: "init",
            description: "guided AGENTS.md setup",
            kind: "unsaid",
          },
          {
            name: "review",
            description:
              "review changes [commit|branch|pr], defaults to uncommitted",
            kind: "unsaid",
          },
        ],
      },
    ]);
    expect(
      translate(
        update({
          sessionUpdate: "available_commands_update",
          availableCommands: [
            { name: "" },
            { description: "no name" },
            { name: "plan" },
          ],
        }),
      ),
    ).toEqual([
      {
        kind: "commands",
        commands: [{ name: "plan", description: null, kind: "unsaid" }],
      },
    ]);
  });

  test("is the same on a second read, after other lines", () => {
    const lines = Object.values(TAPE);
    const first = lines.map(translate);
    expect([...lines].reverse().map(translate).reverse()).toEqual(first);
  });
});

describe("the lines followed in the order a Running hears them", () => {
  const heard = (lines: readonly string[]): readonly ProgramEvent[] => {
    const follow = following();
    follow.turnStarted();
    return lines.flatMap((line) => follow.heard(line));
  };

  test("words are spoken whole when the next item begins, as the old transport closed a message at the next one", () => {
    const thought = update({
      sessionUpdate: "agent_thought_chunk",
      messageId: "msg_0aacc952c001XDoO0QYo1LLV4h",
      content: { type: "text", text: "hmm" },
    });
    const events = heard([thought, TAPE.said, TAPE.saidMore, TAPE.bashOpened]);
    expect(
      events.filter(
        (event) => event.kind === "item-closed" || event.kind === "item-opened",
      ),
    ).toEqual([
      {
        kind: "item-opened",
        item: itemRef("msg_0aacc952c001XDoO0QYo1LLV4h.thinking"),
        what: { kind: "thinking" },
      },
      {
        kind: "item-closed",
        item: itemRef("msg_0aacc952c001XDoO0QYo1LLV4h.thinking"),
        outcome: { kind: "done" },
      },
      { kind: "item-opened", item: MESSAGE, what: { kind: "message" } },
      { kind: "item-opened", item: MESSAGE, what: { kind: "message" } },
      { kind: "item-closed", item: MESSAGE, outcome: { kind: "done" } },
      {
        kind: "item-opened",
        item: BASH,
        what: {
          kind: "call",
          does: "shell",
          name: "bash",
          title: "bash",
          gist: "",
        },
      },
    ]);
  });

  test("the turn's answer closes the words left open, done, before the turn ends; a tool it left open is the daemon's to end", () => {
    const events = heard([TAPE.bashOpened, TAPE.said, TAPE.answered]);
    expect(events.slice(-3)).toEqual([
      { kind: "item-closed", item: MESSAGE, outcome: { kind: "done" } },
      { kind: "usage", inputTokens: 120, outputTokens: 12 },
      { kind: "turn-ended" },
    ]);
    expect(events.filter((event) => event.kind === "item-closed")).toEqual([
      { kind: "item-closed", item: MESSAGE, outcome: { kind: "done" } },
    ]);
  });

  test("a cancelled turn closes all it left open as stopped", () => {
    const events = heard([TAPE.bashOpened, TAPE.said, TAPE.cancelled]);
    expect(events.filter((event) => event.kind === "item-closed")).toEqual([
      { kind: "item-closed", item: BASH, outcome: { kind: "stopped" } },
      { kind: "item-closed", item: MESSAGE, outcome: { kind: "stopped" } },
    ]);
  });

  test("a tool whose ask Tend declined closes blocked, not failed", () => {
    const follow = following();
    follow.turnStarted();
    follow.declined("call_fake_1");
    expect(follow.heard(TAPE.rejected).at(-1)).toEqual({
      kind: "item-closed",
      item: BASH,
      outcome: { kind: "blocked", why: DECLINED },
    });
  });

  test("words OpenCode does not name are named by their turn, so the next turn's open again", () => {
    const follow = following();
    const unnamed = update({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "hi" },
    });
    follow.turnStarted();
    const first = follow.heard(unnamed);
    follow.heard(TAPE.answered);
    follow.turnStarted();
    const second = follow.heard(unnamed);
    expect([first[0], second[0]]).toEqual([
      {
        kind: "item-opened",
        item: itemRef("turn-1.message"),
        what: { kind: "message" },
      },
      {
        kind: "item-opened",
        item: itemRef("turn-2.message"),
        what: { kind: "message" },
      },
    ]);
  });

  test("a turn OpenCode answers with an error closes what was open and says why in a failed message", () => {
    const follow = following();
    follow.turnStarted();
    follow.heard(TAPE.said);
    const failed = itemRef("turn-1.failed");
    expect(
      follow.failedTurn(null, "Internal error: the provider went away"),
    ).toEqual([
      { kind: "item-closed", item: MESSAGE, outcome: { kind: "done" } },
      { kind: "item-opened", item: failed, what: { kind: "message" } },
      {
        kind: "text-delta",
        item: failed,
        text: "Internal error: the provider went away",
      },
      {
        kind: "item-closed",
        item: failed,
        outcome: {
          kind: "failed",
          why: "Internal error: the provider went away",
        },
      },
      { kind: "turn-ended" },
    ]);
  });

  test("2.x Code Mode execute calling a single Tend MCP tool defers opening until its tool is known, then opens as that tool", () => {
    const ref = itemRef("call_cm_1");
    const pending = update({
      sessionUpdate: "tool_call",
      toolCallId: "call_cm_1",
      title: "execute",
      kind: "other",
      status: "pending",
      rawInput: {},
    });
    const running = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_cm_1",
      status: "in_progress",
      kind: "other",
      title: "execute",
      rawInput: {
        code: 'return await tools.tend_0123456789abcdef.shelf_put({ item: "honey" });',
      },
    });
    const done = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_cm_1",
      status: "completed",
      content: [{ type: "content", content: { type: "text", text: "put" } }],
      rawOutput: {
        output: "put",
        metadata: {
          toolCalls: [
            {
              tool: "tend_0123456789abcdef.shelf_put",
              status: "completed",
              input: { item: "honey" },
            },
          ],
        },
      },
    });
    const events = heard([pending, running, done]);
    expect(events).toEqual([
      {
        kind: "item-opened",
        item: ref,
        what: { kind: "tool", tool: "shelf_put" },
      },
      {
        kind: "tool-input",
        item: ref,
        input: {
          code: 'return await tools.tend_0123456789abcdef.shelf_put({ item: "honey" });',
        },
      },
      { kind: "tool-input", item: ref, input: { item: "honey" } },
      {
        kind: "tool-output",
        item: ref,
        output: { kind: "whole", text: "put" },
      },
      { kind: "item-closed", item: ref, outcome: { kind: "done" } },
    ]);
  });

  test("2.x Code Mode execute calling multiple tools stays an execute command", () => {
    const ref = itemRef("call_cm_2");
    const pending = update({
      sessionUpdate: "tool_call",
      toolCallId: "call_cm_2",
      title: "execute",
      kind: "other",
      status: "pending",
      rawInput: {},
    });
    const running = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_cm_2",
      status: "in_progress",
      kind: "other",
      title: "execute",
      rawInput: {
        code: "await tools.tend_0123456789abcdef.a(); await tools.tend_0123456789abcdef.b();",
      },
    });
    const events = heard([pending, running]);
    expect(events[0]).toEqual({
      kind: "item-opened",
      item: ref,
      what: {
        kind: "call",
        does: "codemode",
        name: "execute",
        title: "execute",
        gist: "await tools.tend_0123456789abcdef.a(); await tools.tend_0123456789abcdef.b();",
      },
    });
  });

  test("2.x Code Mode execute calling multiple tools says the calls its code makes, then the calls OpenCode says it made", () => {
    const ref = itemRef("call_cm_3");
    const pending = update({
      sessionUpdate: "tool_call",
      toolCallId: "call_cm_3",
      title: "execute",
      kind: "other",
      status: "pending",
      rawInput: {},
    });
    const running = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_cm_3",
      status: "in_progress",
      kind: "other",
      title: "execute",
      rawInput: {
        code: "await tools.tend_0123456789abcdef.a(); await tools.tend_0123456789abcdef.b();",
      },
    });
    const done = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_cm_3",
      status: "completed",
      rawOutput: {
        output: "ok",
        metadata: {
          toolCalls: [
            { tool: "tend_0123456789abcdef.a" },
            { tool: "tend_0123456789abcdef.a" },
            { tool: "tend_0123456789abcdef.b" },
          ],
        },
      },
    });
    const inner = heard([pending, running, done]).filter(
      (event) => event.kind === "inner-calls",
    );
    expect(inner).toEqual([
      {
        kind: "inner-calls",
        item: ref,
        calls: [
          { tool: "a", given: null },
          { tool: "b", given: null },
        ],
        from: "code",
      },
      {
        kind: "inner-calls",
        item: ref,
        calls: [
          { tool: "a", given: null },
          { tool: "a", given: null },
          { tool: "b", given: null },
        ],
        from: "ran",
      },
    ]);
  });

  test("a skill opened before OpenCode names it takes its name once it is said, and only once", () => {
    const skill = itemRef("call_s");
    const named = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_s",
      status: "in_progress",
      kind: "other",
      title: "skill",
      rawInput: { name: "tdd" },
    });
    const opens = heard([
      update({
        sessionUpdate: "tool_call",
        toolCallId: "call_s",
        title: "skill",
        kind: "other",
        status: "pending",
        rawInput: {},
      }),
      named,
      named,
    ]).filter((event) => event.kind === "item-opened");
    expect(opens).toEqual([
      {
        kind: "item-opened",
        item: skill,
        what: {
          kind: "call",
          does: "skill",
          name: "skill",
          title: "skill",
          gist: "",
        },
      },
      {
        kind: "item-opened",
        item: skill,
        what: {
          kind: "call",
          does: "skill",
          name: "skill",
          title: "skill",
          gist: "tdd",
        },
      },
    ]);
  });

  test("2.x completed shell update without title keeps the opened command line when reporting non-zero exit", () => {
    const opened = update({
      sessionUpdate: "tool_call",
      toolCallId: "call_sh",
      title: "shell",
      kind: "execute",
      status: "pending",
      rawInput: {},
    });
    const running = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_sh",
      status: "in_progress",
      kind: "execute",
      title: "exit 7",
      rawInput: { command: "exit 7" },
    });
    const done = update({
      sessionUpdate: "tool_call_update",
      toolCallId: "call_sh",
      status: "completed",
      content: [{ type: "content", content: { type: "text", text: "" } }],
      rawOutput: { output: "", metadata: { exit: 7 } },
    });
    const events = heard([opened, running, done]);
    expect(events.at(-1)).toEqual({
      kind: "item-closed",
      item: itemRef("call_sh"),
      outcome: { kind: "failed", why: "`exit 7` exited 7" },
    });
  });

  test("2.x compaction summary chunks supply the summary when compaction_update completed omits it", () => {
    const events = heard([
      update({ sessionUpdate: "compaction_update", status: "in_progress" }),
      update({
        sessionUpdate: "compaction_summary_chunk",
        content: { type: "text", text: "Kept " },
      }),
      update({
        sessionUpdate: "compaction_summary_chunk",
        content: { type: "text", text: "the plan." },
      }),
      update({ sessionUpdate: "compaction_update", status: "completed" }),
    ]);
    expect(events).toEqual([
      { kind: "compacting" },
      { kind: "context-reset", summary: "Kept the plan." },
    ]);
  });
});

describe("OpenCode's facts under the box", () => {
  test("the recorded usage is the context used against its size; a cost of nothing says no cost", () => {
    expect(translate(TAPE.usage)).toEqual([
      {
        kind: "facts",
        facts: [
          {
            id: "context",
            label: "context",
            value: "120 / 128k (0%)",
            gauge: { used: 120, size: 128_000, percent: 0 },
          },
        ],
      },
    ]);
  });

  test("a cost above nothing follows the context in its currency, dollars by sign; a size of nothing has no share; a usage without its size says nothing", () => {
    const used = (fields: object) =>
      translate(update({ sessionUpdate: "usage_update", ...fields }));
    expect(
      used({
        used: 41_200,
        size: 1_000_000,
        cost: { amount: 0.42, currency: "USD" },
      }),
    ).toEqual([
      {
        kind: "facts",
        facts: [
          {
            id: "context",
            label: "context",
            value: "41.2k / 1M (4%)",
            gauge: { used: 41_200, size: 1_000_000, percent: 4 },
          },
          { id: "cost", label: "cost", value: "$0.42", gauge: null },
        ],
      },
    ]);
    expect(
      used({ used: 41_200, size: 1_000_000, cost: { amount: 12.6 } }),
    ).toEqual([
      {
        kind: "facts",
        facts: [
          {
            id: "context",
            label: "context",
            value: "41.2k / 1M (4%)",
            gauge: { used: 41_200, size: 1_000_000, percent: 4 },
          },
          { id: "cost", label: "cost", value: "$13", gauge: null },
        ],
      },
    ]);
    expect(
      used({
        used: 41_200,
        size: 1_000_000,
        cost: { amount: 1.5, currency: "EUR" },
      }),
    ).toEqual([
      {
        kind: "facts",
        facts: [
          {
            id: "context",
            label: "context",
            value: "41.2k / 1M (4%)",
            gauge: { used: 41_200, size: 1_000_000, percent: 4 },
          },
          { id: "cost", label: "cost", value: "EUR 1.50", gauge: null },
        ],
      },
    ]);
    expect(used({ used: 120, size: 0 })).toEqual([
      {
        kind: "facts",
        facts: [
          { id: "context", label: "context", value: "120 / 0", gauge: null },
        ],
      },
    ]);
    expect(used({ used: 120 })).toEqual([]);
  });
});
