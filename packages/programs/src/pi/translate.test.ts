import { describe, expect, test } from "bun:test";

import {
  WindowName,
  itemRef,
  type ItemOutcome,
  type ModelRefusal,
  type ProgramEvent,
} from "../index";
import { NO_SIGNS, type SpentSign } from "../spent";
import { answerOf, following, refusalOf, translating } from "./translate";

const translate = translating(NO_SIGNS);

const line = (frame: object): string => JSON.stringify(frame);

const spent = (reason: string): ModelRefusal => ({
  kind: "spent",
  window: WindowName.spelled("budget"),
  resets: null,
  reason,
});

const ended = (message: object): string =>
  line({ type: "message_end", message });

const failed = (errorMessage: string): string =>
  ended({
    role: "assistant",
    content: [],
    responseId: "chatcmpl-1",
    usage: { input: 3, output: 0 },
    stopReason: "error",
    errorMessage,
  });

describe("how Pi's failures decode", () => {
  test("an error a spent sign names spends the budget window keeping the provider's message; with no sign a 429 is rate limited, a 401 or an expired key is signed out", () => {
    const litellm =
      '422: {"message":"Budget has been exceeded! Key=example-local-key (sk-...DEMO) Current cost: 10.0, Max budget: 10.0","type":"budget_exceeded","param":null,"code":"422"}';
    const nested = `429 ${JSON.stringify({ error: { message: "ExceededBudget: User=ana over budget", type: "budget_exceeded" } })}`;
    const signs = [
      { status: 422, says: "budget_exceeded" },
      { status: 429, says: "ExceededBudget" },
    ];
    expect(refusalOf(signs, litellm)).toEqual(
      spent("Budget has been exceeded"),
    );
    expect(refusalOf(signs, nested)).toEqual(
      spent("ExceededBudget: User=ana over budget"),
    );
    expect([
      refusalOf([], litellm),
      refusalOf([{ status: 429, says: "budget_exceeded" }], litellm),
      refusalOf([{ status: 422, says: "over quota" }], litellm),
    ]).toEqual([null, null, null]);
    expect(
      refusalOf(
        [],
        "429 Budget has been exceeded! Current cost: 51.2, Max budget: 50.0",
      ),
    ).toEqual({ kind: "rate-limited", resets: null });
    expect(refusalOf([], "429 Too many requests, slow down")).toEqual({
      kind: "rate-limited",
      resets: null,
    });
    expect(refusalOf([], "401 Invalid proxy server token passed")).toEqual({
      kind: "signed-out",
    });
    expect(
      refusalOf(
        [],
        "Your authentication token has expired. Please sign in again.",
      ),
    ).toEqual({ kind: "signed-out" });
    expect(refusalOf([], "401: invalid api key, fetch failed")).toEqual({
      kind: "signed-out",
    });
    expect(refusalOf([], "4290 is not a status")).toBeNull();
  });

  test("a reply that failed on a spent key, read live from the signs, is refused as spent and shows no failed reply", () => {
    const litellm =
      '422: {"message":"Budget has been exceeded! Key=example-local-key (sk-...DEMO) Current cost: 10.0, Max budget: 10.0","type":"budget_exceeded","param":null,"code":"422"}';
    const said = ended({
      role: "assistant",
      content: [],
      usage: { input: 0, output: 0 },
      stopReason: "error",
      errorMessage: litellm,
      timestamp: 1793355134821,
    });
    let signs: readonly SpentSign[] = [];
    const follow = following(() => signs);
    expect(
      follow(STARTED)
        .concat(follow(said))
        .some((event) => event.kind === "model-refused"),
    ).toBe(false);
    signs = [{ status: 422, says: "budget_exceeded" }];
    expect(follow(STARTED).concat(follow(said))).toEqual([
      { kind: "usage", inputTokens: 0, outputTokens: 0 },
      {
        kind: "model-refused",
        refusal: spent("Budget has been exceeded"),
        said: litellm,
      },
    ]);
  });

  test("a 5xx, a dropped connection and a gateway's missing model-group 404 are server errors, asked again", () => {
    const modelGroup =
      "litellm.NotFoundError: NotFoundError: Fireworks_aiException - No fallback model group found for lookup_groups=fireworks/global/deepseek-v4-1-flash. Fallbacks=[]. Received Model Group=fireworks/global/deepseek-v4-1-flash";
    const errors = [
      "503 Service Unavailable",
      "500 Internal server error mentioning 429",
      "fetch failed",
      "read ECONNRESET",
      "connect ETIMEDOUT 10.0.0.1:443",
      "socket hang up",
      modelGroup,
      "404: Received Model Group=fireworks/global/deepseek-v4-1-flash",
    ];
    for (const error of errors)
      expect([error, refusalOf([], error)]).toEqual([
        error,
        { kind: "server-error" },
      ]);
  });

  test("a plain missing model, a bad request, a forbidden call and a content filter are not asked again", () => {
    expect(refusalOf([], "404: model not found")).toBeNull();
    expect(refusalOf([], "400: bad request")).toBeNull();
    expect(refusalOf([], "403 forbidden, fetch failed")).toBeNull();
    expect(refusalOf([], "5000 is not a status")).toBeNull();
    expect(
      refusalOf([], "upstream said: finish_reason: content_filter"),
    ).toEqual({ kind: "content-refused" });
  });

  test("an assistant message that stopped on an error says why the model would not answer, after its usage", () => {
    expect(translate(failed("429 Too many requests"))).toEqual([
      { kind: "usage", inputTokens: 3, outputTokens: 0 },
      {
        kind: "model-refused",
        refusal: { kind: "rate-limited", resets: null },
        said: "429 Too many requests",
      },
    ]);
    const aborted = ended({
      role: "assistant",
      content: [],
      usage: { input: 0, output: 0 },
      stopReason: "aborted",
      errorMessage: "Request aborted",
    });
    expect(translate(aborted)).toEqual([
      { kind: "usage", inputTokens: 0, outputTokens: 0 },
    ]);
  });

  test("a reply that failed before its first word, for a reason that is no refusal Tend knows, is an empty reply closed failed with Pi's words", () => {
    const why =
      'API key auth failed for provider litellm: Failed to resolve API key for provider "litellm" from shell command';
    const unsaid = ended({
      role: "assistant",
      content: [],
      usage: { input: 0, output: 0 },
      stopReason: "error",
      errorMessage: why,
      timestamp: 1793355134821,
    });
    const item = itemRef("1793355134821");
    const heard: ProgramEvent[] = [
      { kind: "item-opened", item, what: { kind: "message" } },
      { kind: "item-closed", item, outcome: { kind: "failed", why } },
      { kind: "usage", inputTokens: 0, outputTokens: 0 },
    ];
    expect(translate(unsaid)).toEqual(heard);
    expect([STARTED, unsaid].flatMap(following(NO_SIGNS))).toEqual(heard);
  });

  test("words cut short by a stop close stopped, and words a failure cut short close failed with Pi's message", () => {
    const item = itemRef("chatcmpl-2");
    const cut = (stopReason: string, errorMessage: string | null): string =>
      ended({
        role: "assistant",
        content: [{ type: "text", text: "Jam is" }],
        responseId: "chatcmpl-2",
        stopReason,
        ...(errorMessage === null ? {} : { errorMessage }),
      });
    expect(translate(cut("aborted", null))[2]).toEqual({
      kind: "item-closed",
      item,
      outcome: { kind: "stopped" },
    });
    expect(translate(cut("error", "connection reset"))[2]).toEqual({
      kind: "item-closed",
      item,
      outcome: { kind: "failed", why: "connection reset" },
    });
  });
});

describe("a Pi rpc line becomes the program's events", () => {
  test("the agent's start and settling start and end the turn, and a compaction says how it ended", () => {
    expect(translate(line({ type: "agent_start" }))).toEqual([
      { kind: "turn-started" },
    ]);
    expect(translate(line({ type: "agent_end", messages: [] }))).toEqual([]);
    expect(translate(line({ type: "agent_settled", aborted: false }))).toEqual([
      { kind: "turn-ended" },
    ]);
    expect(translate(line({ type: "compaction_start" }))).toEqual([
      { kind: "compacting" },
    ]);
    expect(
      translate(line({ type: "compaction_end", result: { summary: "…" } })),
    ).toEqual([{ kind: "context-reset", summary: "…" }]);
    expect(translate(line({ type: "compaction_end", aborted: true }))).toEqual([
      { kind: "compaction-failed" },
    ]);
  });

  test("an assistant message's words are one message item named by its response id, else its timestamp", () => {
    const item = itemRef("chatcmpl-1");
    const said = {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "hm" },
        { type: "text", text: "Jam is " },
        { type: "text", text: "shelved." },
      ],
      responseId: "chatcmpl-1",
      usage: { input: 5, output: 2 },
      stopReason: "stop",
    };
    expect(translate(ended(said))).toEqual([
      { kind: "item-opened", item, what: { kind: "message" } },
      { kind: "text-delta", item, text: "Jam is shelved." },
      { kind: "item-closed", item, outcome: { kind: "done" } },
      { kind: "usage", inputTokens: 5, outputTokens: 2 },
    ]);
    const stamped = translate(
      ended({
        role: "assistant",
        content: [{ type: "text", text: "hi" }],
        timestamp: 1793355081295,
      }),
    );
    expect(stamped[0]).toEqual({
      kind: "item-opened",
      item: itemRef("1793355081295"),
      what: { kind: "message" },
    });
    expect(
      translate(
        ended({
          role: "user",
          content: [{ type: "text", text: "go" }],
          timestamp: 1,
        }),
      ),
    ).toEqual([]);
  });

  test("Pi's own tool opens a call item named by the tool, showing what it does and its gist, and Tend's tool a tool item under the tool's own name; a call another tool made says nothing", () => {
    const start = (toolName: string, args: object, nested: boolean): string =>
      line({
        type: "tool_execution_start",
        toolCallId: "call_1",
        toolName,
        args,
        ...(nested ? { parentToolCallId: "call_0" } : {}),
      });
    const call = itemRef("call_1");
    expect(translate(start("bash", { command: "true" }, false))).toEqual([
      {
        kind: "item-opened",
        item: call,
        what: {
          kind: "call",
          does: "shell",
          name: "bash",
          title: "bash",
          gist: "true",
        },
      },
      { kind: "tool-input", item: call, input: { command: "true" } },
    ]);
    expect(translate(start("read", { path: "a.ts" }, false))[0]).toEqual({
      kind: "item-opened",
      item: call,
      what: {
        kind: "call",
        does: "read",
        name: "read",
        title: "read",
        gist: "a.ts",
      },
    });
    expect(
      translate(
        start(
          "mcp__github__get_issue",
          { repo: "acme/web", number: 42, title: "Bug" },
          false,
        ),
      )[0],
    ).toEqual({
      kind: "item-opened",
      item: call,
      what: {
        kind: "call",
        does: "mcp",
        name: "mcp__github__get_issue",
        title: "github · get_issue",
        gist: "acme/web · Bug",
      },
    });
    expect(
      translate(
        start("mcp__tend_00112233445566ff__shelf_put", { item: "jam" }, false),
      )[0],
    ).toEqual({
      kind: "item-opened",
      item: call,
      what: { kind: "tool", tool: "shelf_put" },
    });
    expect(translate(start("bash", { command: "true" }, true))).toEqual([]);
  });

  test("Pi's read of a skill's SKILL.md opens a skill call named by the skill", () => {
    const opened = translate(
      line({
        type: "tool_execution_start",
        toolCallId: "call_1",
        toolName: "read",
        args: { path: "/home/me/.pi/agent/skills/tdd/SKILL.md" },
      }),
    )[0];
    expect(opened).toEqual({
      kind: "item-opened",
      item: itemRef("call_1"),
      what: {
        kind: "call",
        does: "skill",
        name: "read",
        title: "read",
        gist: "tdd",
      },
    });
  });

  test("a codemode program opens with its code and the calls its code makes, under either name Pi gives it", () => {
    const code =
      'await tool("bash", { command: "ls" })\nreturn await tools.read({ path: "a.ts" })';
    for (const toolName of ["codemode", "tool_code"]) {
      expect(
        translate(
          line({
            type: "tool_execution_start",
            toolCallId: "call_1",
            toolName,
            args: { code },
          }),
        ),
      ).toEqual([
        {
          kind: "item-opened",
          item: itemRef("call_1"),
          what: {
            kind: "call",
            does: "codemode",
            name: toolName,
            title: toolName,
            gist: code,
          },
        },
        { kind: "tool-input", item: itemRef("call_1"), input: { code } },
        {
          kind: "inner-calls",
          item: itemRef("call_1"),
          calls: [
            { tool: "bash", given: { command: "ls" } },
            { tool: "read", given: { path: "a.ts" } },
          ],
          from: "code",
        },
      ]);
    }
  });

  test("followed along, each call a program makes adds to its calls, and a later program starts with none", () => {
    const follow = following(NO_SIGNS);
    const nestedStart = (parent: string, toolName: string): string =>
      line({
        type: "tool_execution_start",
        toolCallId: `${parent}-${toolName}`,
        toolName,
        args: {},
        parentToolCallId: parent,
      });
    const end = (id: string): string =>
      line({
        type: "tool_execution_end",
        toolCallId: id,
        toolName: "tool_code",
        result: { content: [{ type: "text", text: "ok" }] },
        isError: false,
      });
    const inner = [
      nestedStart("cm", "bash"),
      nestedStart("cm", "read"),
      nestedStart("cm", "bash"),
      end("cm"),
      nestedStart("cm", "read"),
    ]
      .flatMap(follow)
      .flatMap((event) =>
        event.kind === "inner-calls"
          ? [event.calls.map((call) => call.tool)]
          : [],
      );
    expect(inner).toEqual([
      ["bash"],
      ["bash", "read"],
      ["bash", "read", "bash"],
      ["read"],
    ]);
  });

  test("a running tool's update is its whole output so far, and one another tool made says nothing", () => {
    const update = (text: string, nested: boolean): string =>
      line({
        type: "tool_execution_update",
        toolCallId: "call_1",
        toolName: "bash",
        args: { command: "ls" },
        partialResult: { content: [{ type: "text", text }] },
        ...(nested ? { parentToolCallId: "call_0" } : {}),
      });
    expect(translate(update("a.ts\n", false))).toEqual([
      {
        kind: "tool-output",
        item: itemRef("call_1"),
        output: { kind: "whole", text: "a.ts\n" },
      },
    ]);
    expect(translate(update("a.ts\n", true))).toEqual([]);
  });

  test("a tool's end closes its item done, failed with its words when it errs, or blocked with the gate's words when its error carries them", () => {
    const end = (text: string, isError: boolean): string =>
      line({
        type: "tool_execution_end",
        toolCallId: "call_1",
        toolName: "bash",
        result: { content: [{ type: "text", text }] },
        isError,
      });
    const call = itemRef("call_1");
    const output = (text: string): ProgramEvent => ({
      kind: "tool-output",
      item: call,
      output: { kind: "whole", text },
    });
    expect(translate(end("(no output)", false))).toEqual([
      output("(no output)"),
      { kind: "item-closed", item: call, outcome: { kind: "done" } },
    ]);
    expect(translate(end("exit 1", true))).toEqual([
      output("exit 1"),
      {
        kind: "item-closed",
        item: call,
        outcome: { kind: "failed", why: "exit 1" },
      },
    ]);
    expect(
      translate(end("Tend's gate: the gate refused this command", true)),
    ).toEqual([
      output("Tend's gate: the gate refused this command"),
      {
        kind: "item-closed",
        item: call,
        outcome: {
          kind: "blocked",
          why: "Tend's gate: the gate refused this command",
        },
      },
    ]);
  });

  test("a failed call whose own output names the gate further in reads failed, not blocked", () => {
    const said = 'grep: no rule matched "Tend\'s gate"';
    const end = line({
      type: "tool_execution_end",
      toolCallId: "call_1",
      toolName: "bash",
      result: { content: [{ type: "text", text: said }] },
      isError: true,
    });
    expect(translate(end)[1]).toEqual({
      kind: "item-closed",
      item: itemRef("call_1"),
      outcome: { kind: "failed", why: said },
    });
  });

  test("a line that is not JSON, or says nothing Tend reads, gives no event", () => {
    expect(translate("not json")).toEqual([]);
    expect(translate(line({ type: "message_update" }))).toEqual([]);
    expect(
      translate(
        line({
          type: "extension_error",
          error: "no loaded extension connects MCP servers",
        }),
      ),
    ).toEqual([]);
  });
});

const update = (assistantMessageEvent: object): string =>
  line({
    type: "message_update",
    usage: { input: 0, output: 0 },
    assistantMessageEvent,
  });

const STARTED = line({
  type: "message_start",
  message: {
    role: "assistant",
    content: [],
    stopReason: "pending",
    timestamp: 1793355134821,
  },
});

describe("Pi's stream, read along one run", () => {
  test("thinking and words open as they start, grow with each delta and close at their end, and the message's end says its words no second time", () => {
    const follow = following(NO_SIGNS);
    const thinking = itemRef("1793355134821.0");
    const words = itemRef("1793355134821.1");
    const heard = [
      STARTED,
      update({ type: "thinking_start", contentIndex: 0 }),
      update({ type: "thinking_delta", contentIndex: 0, delta: "The person " }),
      update({ type: "thinking_delta", contentIndex: 0, delta: "wants jam." }),
      update({ type: "thinking_end", contentIndex: 0 }),
      update({ type: "text_start", contentIndex: 1 }),
      update({ type: "text_delta", contentIndex: 1, delta: "Jam is " }),
      update({ type: "text_delta", contentIndex: 1, delta: "shelved." }),
      update({ type: "text_end", contentIndex: 1 }),
      ended({
        role: "assistant",
        content: [
          { type: "thinking", thinking: "The person wants jam." },
          { type: "text", text: "Jam is shelved." },
        ],
        responseId: "chatcmpl-9",
        usage: { input: 5, output: 2 },
        stopReason: "stop",
        timestamp: 1793355134821,
      }),
    ].flatMap(follow);
    expect(heard).toEqual([
      { kind: "item-opened", item: thinking, what: { kind: "thinking" } },
      { kind: "text-delta", item: thinking, text: "The person " },
      { kind: "text-delta", item: thinking, text: "wants jam." },
      { kind: "item-closed", item: thinking, outcome: { kind: "done" } },
      { kind: "item-opened", item: words, what: { kind: "message" } },
      { kind: "text-delta", item: words, text: "Jam is " },
      { kind: "text-delta", item: words, text: "shelved." },
      { kind: "item-closed", item: words, outcome: { kind: "done" } },
      { kind: "usage", inputTokens: 5, outputTokens: 2 },
    ]);
  });

  test("a delta whose part never said it started opens it, and a message stopped mid-part closes what is open stopped", () => {
    const follow = following(NO_SIGNS);
    const words = itemRef("1793355134821.0");
    const heard = [
      STARTED,
      update({ type: "text_delta", contentIndex: 0, delta: "Count: one" }),
      ended({
        role: "assistant",
        content: [{ type: "text", text: "Count: one" }],
        stopReason: "aborted",
        timestamp: 1793355134821,
      }),
    ].flatMap(follow);
    expect(heard).toEqual([
      { kind: "item-opened", item: words, what: { kind: "message" } },
      { kind: "text-delta", item: words, text: "Count: one" },
      { kind: "item-closed", item: words, outcome: { kind: "stopped" } },
    ]);
  });

  test("a message that fails after its parts closed says why in an empty reply of its own, and one that fails mid-part says it on that part alone", () => {
    const said = {
      role: "assistant",
      content: [{ type: "text", text: "Count: one" }],
      usage: { input: 4, output: 2 },
      stopReason: "error",
      errorMessage: "connection reset by peer",
      timestamp: 1793355134821,
    };
    const failed: ItemOutcome = {
      kind: "failed",
      why: "connection reset by peer",
    };
    const words = itemRef("1793355134821.0");
    const after = [
      STARTED,
      update({ type: "text_delta", contentIndex: 0, delta: "Count: one" }),
      update({ type: "text_end", contentIndex: 0 }),
      ended(said),
    ].flatMap(following(NO_SIGNS));
    expect(after.slice(2)).toEqual([
      { kind: "item-closed", item: words, outcome: { kind: "done" } },
      {
        kind: "item-opened",
        item: itemRef("1793355134821.failed"),
        what: { kind: "message" },
      },
      {
        kind: "item-closed",
        item: itemRef("1793355134821.failed"),
        outcome: failed,
      },
      { kind: "usage", inputTokens: 4, outputTokens: 2 },
    ]);
    const during = [
      STARTED,
      update({ type: "text_delta", contentIndex: 0, delta: "Count: one" }),
      ended(said),
    ].flatMap(following(NO_SIGNS));
    expect(during.slice(2)).toEqual([
      { kind: "item-closed", item: words, outcome: failed },
      { kind: "usage", inputTokens: 4, outputTokens: 2 },
    ]);
  });

  test("a message that streamed nothing is read whole at its end, and the next message's parts are named apart", () => {
    const follow = following(NO_SIGNS);
    const whole = ended({
      role: "assistant",
      content: [{ type: "text", text: "hi" }],
      responseId: "chatcmpl-3",
      stopReason: "stop",
      timestamp: 1,
    });
    expect(
      [
        line({
          type: "message_start",
          message: { role: "assistant", content: [], timestamp: 1 },
        }),
        whole,
      ].flatMap(follow),
    ).toEqual([...translate(whole)]);
    const next = line({
      type: "message_start",
      message: { role: "assistant", content: [], timestamp: 2 },
    });
    expect(
      [next, update({ type: "text_start", contentIndex: 0 })].flatMap(follow),
    ).toEqual([
      { kind: "item-opened", item: itemRef("2.0"), what: { kind: "message" } },
    ]);
  });
});

describe("Pi's answer to a command", () => {
  test("is read by the command's id, and a refusal keeps Pi's words", () => {
    expect(
      answerOf(
        line({
          id: "tend-1",
          type: "response",
          command: "prompt",
          success: true,
        }),
      ),
    ).toEqual({
      id: "tend-1",
      success: true,
      error: "no reason given",
      data: undefined,
    });
    expect(
      answerOf(
        line({
          id: "tend-2",
          type: "response",
          command: "prompt",
          success: false,
          error: "No model selected",
        }),
      ),
    ).toEqual({
      id: "tend-2",
      success: false,
      error: "No model selected",
      data: undefined,
    });
    expect(
      answerOf(line({ type: "response", command: "abort", success: true })),
    ).toBeNull();
    expect(answerOf(line({ type: "agent_start" }))).toBeNull();
  });
});

const stats = (data: object, success = true): string =>
  line({
    id: "tend-2",
    type: "response",
    command: "get_session_stats",
    success,
    data,
  });

const status = (statusKey: string, statusText: string | null): string =>
  line({
    type: "extension_ui_request",
    id: "ui-1",
    method: "setStatus",
    statusKey,
    ...(statusText === null ? {} : { statusText }),
  });

const reply = (
  outputTokens: number,
  responseStartedAt: number,
  endedAt: number,
): string =>
  status(
    "tend:last-reply",
    JSON.stringify({ outputTokens, responseStartedAt, endedAt }),
  );

const RECORDED_STATS = {
  tokens: { input: 100, output: 20, cacheRead: 80, cacheWrite: 10, total: 210 },
  cost: 0.01,
  contextUsage: { tokens: 210, contextWindow: 100000, percent: 1 },
};

const lastFacts = (lines: readonly string[]) =>
  lines
    .flatMap(following(NO_SIGNS))
    .filter((event) => event.kind === "facts")
    .at(-1) ?? null;

const widget = (fields: object): string =>
  line({
    type: "extension_ui_request",
    id: "ui-9",
    method: "setWidget",
    ...fields,
  });

describe("Pi's widgets (from pi-transport.ts)", () => {
  test("a widget prints above the box unless Pi places it below the editor, its lines stripped of terminal codes", () => {
    expect([
      ...translate(
        widget({
          widgetKey: "plan",
          widgetLines: ["\x1b[31mPlan (2 steps)\x1b[0m", "✓ done read"],
        }),
      ),
      ...translate(
        widget({
          widgetKey: "clock",
          widgetPlacement: "aboveEditor",
          widgetLines: ["09:12 tick"],
        }),
      ),
      ...translate(
        widget({
          widgetKey: "",
          widgetPlacement: "belowEditor",
          widgetLines: ["\x1b[31mplain\x1b[0m"],
        }),
      ),
    ]).toEqual([
      {
        kind: "widget",
        key: "plan",
        placement: "above",
        lines: ["Plan (2 steps)", "✓ done read"],
      },
      {
        kind: "widget",
        key: "clock",
        placement: "above",
        lines: ["09:12 tick"],
      },
      { kind: "widget", key: "", placement: "below", lines: ["plain"] },
    ]);
  });

  test("no lines is the widget gone, and a widget with no key or a line that is not text is not read", () => {
    expect([
      ...translate(widget({ widgetKey: "clock" })),
      ...translate(widget({ widgetKey: 7, widgetLines: ["bad"] })),
      ...translate(widget({ widgetKey: "clock", widgetLines: ["ok", 7] })),
      ...translate(widget({ widgetKey: "clock", widgetLines: "ok" })),
    ]).toEqual([
      { kind: "widget", key: "clock", placement: "above", lines: null },
    ]);
  });

  test("the run's reader reads a widget as the plain reader does", () => {
    expect(
      following(NO_SIGNS)(
        widget({
          widgetKey: "plan",
          widgetPlacement: "belowEditor",
          widgetLines: ["one"],
        }),
      ),
    ).toEqual([
      { kind: "widget", key: "plan", placement: "below", lines: ["one"] },
    ]);
  });
});

describe("Pi's facts under the box", () => {
  test("the running model comes from Pi's own reply and stays through stats and extension updates", () => {
    const follow = following(NO_SIGNS);
    const reply = { role: "assistant", model: "lab/Opus X" };
    const model = { id: "model", label: "model", value: "Opus X", gauge: null };
    expect(follow(line({ type: "message_start", message: reply }))).toEqual([
      { kind: "facts", facts: [model] },
    ]);
    expect(follow(ended(reply))).toEqual([]);
    expect(follow(ended({ role: "user", model: "other" }))).toEqual([]);
    expect(
      follow(
        line({
          type: "message_end",
          parentToolCallId: "inner",
          message: { ...reply, model: "child" },
        }),
      ),
    ).toEqual([]);
    expect(follow(status("model", "not a model"))).toEqual([]);
    for (const update of [stats(RECORDED_STATS), status("lsp", "ready")]) {
      const [event] = follow(update);
      expect(event?.kind === "facts" && event.facts[0]).toEqual(model);
    }
    const [changed] = follow(ended({ ...reply, model: "Haiku X" }));
    expect(changed?.kind === "facts" && changed.facts[0]?.value).toBe(
      "Haiku X",
    );
  });

  test("its session stats are the context against the window with Pi's own share, the cost, and the cache's share of what was read, in that order", () => {
    expect(following(NO_SIGNS)(stats(RECORDED_STATS))).toEqual([
      {
        kind: "facts",
        facts: [
          {
            id: "context",
            label: "context",
            value: "210 / 100k (1%)",
            gauge: { used: 210, size: 100_000, percent: 1 },
          },
          { id: "cost", label: "cost", value: "$0.01", gauge: null },
          { id: "cache", label: "cache", value: "44%", gauge: null },
        ],
      },
    ]);
  });

  test("a context with no tokens names its window, one with neither its share alone; a cost of ten or more is whole dollars, and nothing read has no cache share", () => {
    expect(
      lastFacts([
        stats({
          contextUsage: { contextWindow: 1_000_000, percent: 4.4 },
          cost: 12.4,
        }),
      ]),
    ).toEqual({
      kind: "facts",
      facts: [
        {
          id: "context",
          label: "context",
          value: "window 1M (4%)",
          gauge: { used: null, size: 1_000_000, percent: 4 },
        },
        { id: "cost", label: "cost", value: "$12", gauge: null },
      ],
    });
    expect(lastFacts([stats({ contextUsage: { percent: 140 } })])).toEqual({
      kind: "facts",
      facts: [
        {
          id: "context",
          label: "context",
          value: "100%",
          gauge: { used: null, size: null, percent: 100 },
        },
      ],
    });
    expect(lastFacts([stats({ contextUsage: { tokens: 41_200 } })])).toEqual({
      kind: "facts",
      facts: [{ id: "context", label: "context", value: "41.2k", gauge: null }],
    });
    expect(lastFacts([stats({}, false)])).toBeNull();
  });

  test("each other status an extension sets is a fact of its own, in the order first set, without terminal colour; one cleared goes; the hand and the model listing are not facts", () => {
    const follow = following(NO_SIGNS);
    expect(follow(status("lsp", "\u001b[32m2 servers\u001b[0m"))).toEqual([
      {
        kind: "facts",
        facts: [{ id: "lsp", label: "lsp", value: "2 servers", gauge: null }],
      },
    ]);
    expect(follow(stats(RECORDED_STATS))).toEqual([
      {
        kind: "facts",
        facts: [
          {
            id: "context",
            label: "context",
            value: "210 / 100k (1%)",
            gauge: { used: 210, size: 100_000, percent: 1 },
          },
          { id: "cost", label: "cost", value: "$0.01", gauge: null },
          { id: "cache", label: "cache", value: "44%", gauge: null },
          { id: "lsp", label: "lsp", value: "2 servers", gauge: null },
        ],
      },
    ]);
    expect(follow(status("hand", "reading the shelf"))).toEqual([]);
    expect(follow(status("tend:model-listing", "{}"))).toEqual([]);
    expect(follow(status("lsp", null))).toEqual([
      {
        kind: "facts",
        facts: [
          {
            id: "context",
            label: "context",
            value: "210 / 100k (1%)",
            gauge: { used: 210, size: 100_000, percent: 1 },
          },
          { id: "cost", label: "cost", value: "$0.01", gauge: null },
          { id: "cache", label: "cache", value: "44%", gauge: null },
        ],
      },
    ]);
  });
});

describe("Pi's pace on its last reply", () => {
  const paceOf = (lines: readonly string[]) =>
    lastFacts(lines)?.facts.find((fact) => fact.id === "outputRate") ?? null;

  test("a rated reply is its output tokens over the seconds from its first frame to its end, rounded, after the cache", () => {
    expect(
      lastFacts([stats(RECORDED_STATS), reply(476, 1_000, 11_000)]),
    ).toEqual({
      kind: "facts",
      facts: [
        {
          id: "context",
          label: "context",
          value: "210 / 100k (1%)",
          gauge: { used: 210, size: 100_000, percent: 1 },
        },
        { id: "cost", label: "cost", value: "$0.01", gauge: null },
        { id: "cache", label: "cache", value: "44%", gauge: null },
        { id: "outputRate", label: "Pace", value: "48 tok/s", gauge: null },
      ],
    });
  });

  test("a reply under 50 output tokens or under a second is not rated and clears the pace; one that does not read leaves it", () => {
    const rated = reply(476, 1_000, 11_000);
    expect(paceOf([rated, reply(49, 1_000, 11_000)])).toBeNull();
    expect(paceOf([rated, reply(500, 1_000, 1_999)])).toBeNull();
    expect(paceOf([rated, status("tend:last-reply", "not json")])).toEqual({
      id: "outputRate",
      label: "Pace",
      value: "48 tok/s",
      gauge: null,
    });
    expect(
      paceOf([
        rated,
        status(
          "tend:last-reply",
          JSON.stringify({
            outputTokens: 60,
            responseStartedAt: 5,
            endedAt: 1,
            extra: 1,
          }),
        ),
      ]),
    ).toEqual({
      id: "outputRate",
      label: "Pace",
      value: "48 tok/s",
      gauge: null,
    });
    expect(paceOf([rated, reply(100, 2_000, 1_000)])).toEqual({
      id: "outputRate",
      label: "Pace",
      value: "48 tok/s",
      gauge: null,
    });
  });
});
