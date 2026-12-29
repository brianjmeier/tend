import { describe, expect, test } from "bun:test";
import { NO_SIGNS, type SpentSign } from "../spent";

import {
  callsInCode,
  itemRef,
  prompt,
  resumeToken,
  WindowName,
  type ProgramEvent,
} from "../index";
import { interruptFrame, promptFrame } from "./frames";
import { FAKE_START, manualClock } from "../../../world/src/fake";
import { following as followClaude, stopAnswer, translate } from "./translate";

const following = (signs: () => readonly SpentSign[]) =>
  followClaude(signs, manualClock(FAKE_START));

const CONVERSATION = "9157e6bf-384f-4d96-b46a-a9cb3f156f41";

const line = (frame: object): string => JSON.stringify(frame);

const INIT = line({
  type: "system",
  subtype: "init",
  cwd: "/work",
  session_id: CONVERSATION,
  tools: ["Task", "Bash"],
  mcp_servers: [],
});

const HOOK_STARTED = line({
  type: "system",
  subtype: "hook_started",
  hook_id: "ac5a42b3",
  hook_name: "SessionStart:startup",
  session_id: CONVERSATION,
});

const REPLAY = line({
  type: "user",
  message: {
    role: "user",
    content: [{ text: "put jam on the shelf", type: "text" }],
  },
  session_id: CONVERSATION,
  parent_tool_use_id: null,
  uuid: "73eacf26-e45c-4525-aff8-f317d539144f",
  isReplay: true,
});

const INTERRUPTED = line({
  type: "user",
  message: {
    role: "user",
    content: [{ type: "text", text: "[Request interrupted by user]" }],
  },
  parent_tool_use_id: null,
  session_id: CONVERSATION,
  uuid: "6b88d6f2-316a-4cc3-91c2-52245eaf07c6",
});

const THINKING = line({
  type: "assistant",
  message: {
    model: "claude-haiku-5-5",
    id: "msg_1",
    type: "message",
    role: "assistant",
    content: [{ type: "thinking", thinking: "", signature: "" }],
  },
  session_id: CONVERSATION,
  uuid: "1da252cd-3d8d-457a-9a5e-1d5a6dfbfc02",
});

const TOOL_USE = line({
  type: "assistant",
  message: {
    role: "assistant",
    content: [
      {
        type: "tool_use",
        id: "toolu_01PHAoVStKcmpBwpyYTKUVKw",
        name: "mcp__tend_d1299cda6a5f3fe7__shelf_put",
        input: { item: "jam" },
        caller: { type: "direct" },
      },
    ],
  },
  session_id: CONVERSATION,
  uuid: "8fd6dce4-8276-4bc4-ae5d-b177b1132d0c",
});

const BASH = line({
  type: "assistant",
  message: {
    role: "assistant",
    content: [
      {
        type: "tool_use",
        id: "toolu_01Hi8BoyLfkBA2XWAsdXQU9y",
        name: "Bash",
        input: { command: "true", description: "Run true" },
      },
    ],
  },
  uuid: "5d76c39c-a71e-4c7e-9d3f-0d1f2a3b4c5d",
});

const TOOL_DONE = line({
  type: "user",
  message: {
    role: "user",
    content: [
      {
        tool_use_id: "toolu_01PHAoVStKcmpBwpyYTKUVKw",
        type: "tool_result",
        content: [{ type: "text", text: "On the shelf: jam" }],
      },
    ],
  },
  uuid: "8c3e5df3-84ac-41b2-bb76-38ee1af49aab",
  tool_result_meta: [
    {
      id: "toolu_01PHAoVStKcmpBwpyYTKUVKw",
      permission_decision: {
        decision: "accept",
        source: "config",
        reason_type: "mode",
      },
    },
  ],
});

const TOOL_REFUSED = line({
  type: "user",
  message: {
    role: "user",
    content: [
      {
        type: "tool_result",
        content: "PreToolUse:Bash hook error: the gate refused this command",
        is_error: true,
        tool_use_id: "toolu_01YFLt2qm4ruxXr76mapgMWt",
      },
    ],
  },
  uuid: "611159ac-fe2e-4ecd-be95-66a09e956d43",
  tool_result_meta: [
    {
      id: "toolu_01YFLt2qm4ruxXr76mapgMWt",
      non_execution_kind: "permission-rule",
      permission_decision: {
        decision: "reject",
        source: "hook",
        reason_type: "hook",
      },
    },
  ],
});

const TOOL_FAILED = line({
  type: "user",
  message: {
    role: "user",
    content: [
      {
        type: "tool_result",
        content: "Exit code 1",
        is_error: true,
        tool_use_id: "toolu_01Hi8BoyLfkBA2XWAsdXQU9y",
      },
    ],
  },
  uuid: "5c2b9a41-7e0d-4f3a-9b6c-2d8e1f0a3b47",
  tool_result_meta: [
    {
      id: "toolu_01Hi8BoyLfkBA2XWAsdXQU9y",
      permission_decision: { decision: "accept" },
    },
  ],
});

const TEXT = line({
  type: "assistant",
  message: {
    role: "assistant",
    content: [
      { type: "text", text: "Jam is " },
      { type: "text", text: "on the shelf." },
    ],
  },
  session_id: CONVERSATION,
  uuid: "f2fe710a-a4fd-4a61-a50d-013d7992f441",
});

const RESULT = line({
  type: "result",
  subtype: "success",
  is_error: false,
  duration_api_ms: 10416,
  stop_reason: "end_turn",
  session_id: CONVERSATION,
  usage: {
    input_tokens: 8,
    cache_creation_input_tokens: 54141,
    output_tokens: 753,
  },
});

describe("a Claude Code line becomes the program's events", () => {
  test("init says how to resume the conversation, and other system lines say nothing", () => {
    expect(translate(INIT)).toEqual([
      { kind: "resumable", token: resumeToken(CONVERSATION) },
    ]);
    expect(translate(HOOK_STARTED)).toEqual([]);
  });

  test("individual task events keep background work running across turn end until the last task settles", () => {
    const follow = following(NO_SIGNS);
    const task = (subtype: string, task_id: string, status: string) =>
      follow(
        line({
          type: "system",
          subtype,
          task_id,
          status,
          session_id: CONVERSATION,
        }),
      );
    expect(task("task_started", "bash", "running")).toEqual([
      { kind: "background", work: "running" },
    ]);
    expect(task("task_started", "agent", "running")).toEqual([]);
    expect(follow(RESULT).at(-1)).toEqual({ kind: "turn-ended" });
    expect(task("task_notification", "bash", "completed")).toEqual([]);
    expect(task("task_notification", "bash", "completed")).toEqual([]);
    expect(task("task_notification", "agent", "failed")).toEqual([
      { kind: "background", work: "none" },
    ]);
  });

  test("an async agent and a shell task share the program's active list across updates", () => {
    const follow = following(NO_SIGNS);
    const agent = {
      type: "user",
      tool_use_result: { status: "async_launched", agentId: "a1" },
      message: { content: [] },
    };
    expect(follow(line({ ...agent, isReplay: true }))).not.toContainEqual({
      kind: "background",
      work: "running",
    });
    expect(follow(line(agent))).toContainEqual({
      kind: "background",
      work: "running",
    });
    follow(
      line({
        type: "system",
        subtype: "background_tasks_changed",
        tasks: [{ id: "a1" }, { id: "bash" }],
      }),
    );
    expect(
      follow(
        line({
          type: "system",
          subtype: "task_notification",
          task_id: "a1",
          status: "completed",
        }),
      ),
    ).toEqual([]);
    expect(
      follow(
        line({
          type: "system",
          subtype: "task_updated",
          task_id: "bash",
          patch: { status: "stopped" },
        }),
      ),
    ).toEqual([{ kind: "background", work: "none" }]);
  });

  test("a background shell result without a start event counts until its notification or a fresh task list", () => {
    const follow = following(NO_SIGNS);
    const start = line({
      type: "user",
      tool_use_result: { backgroundTaskId: "check" },
      message: { content: [] },
    });
    const finish = line({
      type: "system",
      subtype: "task_notification",
      task_id: "check",
      status: "completed",
    });
    expect(follow(start)).toContainEqual({
      kind: "background",
      work: "running",
    });
    expect(follow(finish)).toEqual([{ kind: "background", work: "none" }]);
    follow(start);
    expect(
      follow(
        line({
          type: "system",
          subtype: "background_tasks_changed",
          tasks: [],
        }),
      ),
    ).toEqual([{ kind: "background", work: "none" }]);
    expect(follow(finish)).toEqual([]);
  });

  describe("once Claude Code says its session's state", () => {
    const NONE_LEFT = { kind: "background", work: "none" } as const;
    const system = (subtype: string, fields: object) =>
      line({ type: "system", subtype, session_id: CONVERSATION, ...fields });
    const session = (state: string) =>
      system("session_state_changed", { state });
    const listed = (...ids: readonly string[]) =>
      system("background_tasks_changed", {
        tasks: ids.map((task_id) => ({ task_id })),
      });
    const ends = (task_id: string, patched: string, status: string) => [
      system("task_updated", { task_id, patch: { status: patched } }),
      system("task_notification", { task_id, status }),
      listed(),
    ];
    const edges = (...said: readonly string[]) => {
      const follow = following(NO_SIGNS);
      return said.map((one) =>
        follow(one).filter(
          (event) => event.kind === "background" || event.kind === "turn-ended",
        ),
      );
    };

    test("a task that ends between turns leaves work running until the turn that reads it is over", () => {
      const told = edges(
        session("running"),
        listed("a"),
        RESULT,
        session("idle"),
        ...ends("a", "completed", "completed"),
        session("running"),
        INIT,
        RESULT,
        session("idle"),
      );
      expect(told.slice(2)).toEqual([
        [{ kind: "turn-ended" }],
        [],
        [],
        [],
        [],
        [],
        [],
        [],
        [NONE_LEFT, { kind: "turn-ended" }],
      ]);
    });

    test("a task that ends unread inside a turn leaves work running at that turn's end when Claude Code goes on, and none when it is idle", () => {
      const turn = [
        session("running"),
        listed("a"),
        ...ends("a", "failed", "failed"),
        RESULT,
      ];
      expect(edges(...turn, INIT).slice(2)).toEqual([
        [],
        [],
        [],
        [],
        [{ kind: "turn-ended" }],
      ]);
      expect(edges(...turn, session("idle")).at(-1)).toEqual([
        NONE_LEFT,
        { kind: "turn-ended" },
      ]);
    });

    test("another task started in the turn that reads the first one's end keeps work running through that turn's end and the idle session", () => {
      const told = edges(
        session("running"),
        listed("a"),
        ...ends("a", "completed", "completed"),
        listed("b"),
        system("task_started", { task_id: "b" }),
        RESULT,
        session("idle"),
      );
      expect(told.flat()).not.toContainEqual(NONE_LEFT);
      expect(told.at(-2)).toEqual([{ kind: "turn-ended" }]);
    });

    test("a task stopped between turns leaves work running until the turn that reads it is over", () => {
      const told = edges(
        session("running"),
        listed("watch"),
        RESULT,
        session("idle"),
        ...ends("watch", "killed", "stopped"),
        session("running"),
        INIT,
        RESULT,
        session("idle"),
      );
      expect(told.slice(4, -1).flat()).toEqual([]);
      expect(told.at(-1)).toEqual([NONE_LEFT, { kind: "turn-ended" }]);
    });
  });

  test("background work running, ambient watchers included, says running, and none left says none", () => {
    const tasks = (listed: readonly object[]) =>
      line({
        type: "system",
        subtype: "background_tasks_changed",
        tasks: listed,
        session_id: CONVERSATION,
      });
    expect([
      translate(tasks([{ id: "b1", kind: "bash", status: "running" }])),
      translate(tasks([{ id: "m1", kind: "monitor", ambient: true }])),
      translate(tasks([])),
    ]).toEqual([
      [{ kind: "background", work: "running" }],
      [{ kind: "background", work: "running" }],
      [{ kind: "background", work: "none" }],
    ]);
  });

  test("the person's words replayed start the turn; other user words do not", () => {
    expect(translate(REPLAY)).toEqual([{ kind: "turn-started" }]);
    expect(translate(INTERRUPTED)).toEqual([]);
  });

  test("assistant text is one message item, opened, said and closed, named by the line's uuid", () => {
    const item = "f2fe710a-a4fd-4a61-a50d-013d7992f441";
    expect(translate(TEXT)).toEqual([
      { kind: "item-opened", item: itemRef(item), what: { kind: "message" } },
      { kind: "text-delta", item: itemRef(item), text: "Jam is on the shelf." },
      { kind: "item-closed", item: itemRef(item), outcome: { kind: "done" } },
    ]);
    expect(translate(THINKING)).toEqual([]);
  });

  test("assistant thinking with words is one thinking item, named by the line's uuid, and empty thinking says nothing", () => {
    const item = itemRef("1da252cd-3d8d-457a-9a5e-1d5a6dfbfc02");
    const thought = THINKING.replace(
      '"thinking":""',
      '"thinking":"The shelf is full."',
    );
    expect(translate(thought)).toEqual([
      { kind: "item-opened", item, what: { kind: "thinking" } },
      { kind: "text-delta", item, text: "The shelf is full." },
      { kind: "item-closed", item, outcome: { kind: "done" } },
    ]);
  });

  test("a call of Tend's tool opens a tool item under the tool's own name with its arguments, and its result is its whole output and closes it done", () => {
    const item = itemRef("toolu_01PHAoVStKcmpBwpyYTKUVKw");
    expect(translate(TOOL_USE)).toEqual([
      { kind: "item-opened", item, what: { kind: "tool", tool: "shelf_put" } },
      { kind: "tool-input", item, input: { item: "jam" } },
    ]);
    expect(translate(TOOL_DONE)).toEqual([
      {
        kind: "tool-output",
        item,
        output: { kind: "whole", text: "On the shelf: jam" },
      },
      { kind: "item-closed", item, outcome: { kind: "done" } },
    ]);
  });

  test("Claude Code's Skill tool, or its read of a skill's SKILL.md, opens a skill call named by the skill", () => {
    const used = (name: string, input: object) =>
      translate(
        line({
          type: "assistant",
          message: {
            role: "assistant",
            content: [{ type: "tool_use", id: "toolu_skill", name, input }],
          },
          uuid: "5d76c39c-a71e-4c7e-9d3f-0d1f2a3b4c00",
        }),
      )[0];
    expect([
      used("Skill", { skill: "tdd" }),
      used("Read", { file_path: "/home/me/.claude/skills/diagnose/SKILL.md" }),
    ]).toEqual([
      {
        kind: "item-opened",
        item: itemRef("toolu_skill"),
        what: {
          kind: "call",
          does: "skill",
          name: "Skill",
          title: "Skill",
          gist: "tdd",
        },
      },
      {
        kind: "item-opened",
        item: itemRef("toolu_skill"),
        what: {
          kind: "call",
          does: "skill",
          name: "Read",
          title: "Read",
          gist: "diagnose",
        },
      },
    ]);
  });

  test("Claude Code's own tool opens a call item under its name, showing it runs a shell command and its line, with its arguments, and a refused one closes blocked with why", () => {
    const bash = itemRef("toolu_01Hi8BoyLfkBA2XWAsdXQU9y");
    expect(translate(BASH)).toEqual([
      {
        kind: "item-opened",
        item: bash,
        what: {
          kind: "call",
          does: "shell",
          name: "Bash",
          title: "Bash",
          gist: "true",
        },
      },
      {
        kind: "tool-input",
        item: bash,
        input: { command: "true", description: "Run true" },
      },
    ]);
    const refused = itemRef("toolu_01YFLt2qm4ruxXr76mapgMWt");
    const why = "PreToolUse:Bash hook error: the gate refused this command";
    expect(translate(TOOL_REFUSED)).toEqual([
      {
        kind: "tool-output",
        item: refused,
        output: { kind: "whole", text: why },
      },
      { kind: "item-closed", item: refused, outcome: { kind: "blocked", why } },
    ]);
  });

  test("Claude Code's own question tool opens an asked item, not a command, with its questions as its arguments", () => {
    const asked = {
      questions: [
        {
          question: "Go on?",
          header: "Next",
          options: [{ label: "Yes" }, { label: "No" }],
          multiSelect: false,
        },
      ],
    };
    const call = line({
      type: "assistant",
      message: {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "toolu_01Ask",
            name: "AskUserQuestion",
            input: asked,
          },
        ],
      },
      uuid: "0c1d2e3f-0000-4000-8000-00000000000c",
    });
    expect(translate(call)).toEqual([
      {
        kind: "item-opened",
        item: itemRef("toolu_01Ask"),
        what: { kind: "asked" },
      },
      { kind: "tool-input", item: itemRef("toolu_01Ask"), input: asked },
    ]);
  });

  test("a call that ran and reported an error closes failed with its result's words, and one rejected without the error flag is still blocked", () => {
    const failed = itemRef("toolu_01Hi8BoyLfkBA2XWAsdXQU9y");
    expect(translate(TOOL_FAILED)).toEqual([
      {
        kind: "tool-output",
        item: failed,
        output: { kind: "whole", text: "Exit code 1" },
      },
      {
        kind: "item-closed",
        item: failed,
        outcome: { kind: "failed", why: "Exit code 1" },
      },
    ]);
    const unflagged = TOOL_REFUSED.replace(
      '"is_error":true',
      '"is_error":false',
    );
    expect(translate(unflagged)[1]).toMatchObject({
      outcome: { kind: "blocked" },
    });
  });

  test("a sub-agent call opens an agent item named by its description, or by its kind when it has none, and its report closes it", () => {
    const agent = (name: string, input: object, id: string): string =>
      line({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "tool_use", id, name, input }],
        },
        uuid: "0c1d2e3f-0000-4000-8000-00000000000a",
      });
    const report = line({
      type: "user",
      message: {
        role: "user",
        content: [
          {
            tool_use_id: "toolu_01Agent",
            type: "tool_result",
            content: [{ type: "text", text: "pong" }],
          },
        ],
      },
      uuid: "0c1d2e3f-0000-4000-8000-00000000000b",
      tool_use_result: {
        status: "completed",
        agentId: "a0b1c2d3e4f5a6b7c",
        content: [{ type: "text", text: "pong" }],
      },
    });
    const asked = {
      description: "Reply with pong",
      prompt: "Say pong.",
      subagent_type: "general-purpose",
    };
    expect(translate(agent("Agent", asked, "toolu_01Agent"))).toEqual([
      {
        kind: "item-opened",
        item: itemRef("toolu_01Agent"),
        what: { kind: "agent", name: "Reply with pong" },
      },
      { kind: "tool-input", item: itemRef("toolu_01Agent"), input: asked },
    ]);
    expect(
      translate(
        agent(
          "Task",
          { prompt: "Say pong.", subagent_type: "Explore" },
          "toolu_01Task",
        ),
      )[0],
    ).toEqual({
      kind: "item-opened",
      item: itemRef("toolu_01Task"),
      what: { kind: "agent", name: "Explore" },
    });
    expect(translate(report)).toEqual([
      {
        kind: "tool-output",
        item: itemRef("toolu_01Agent"),
        output: { kind: "whole", text: "pong" },
      },
      {
        kind: "item-closed",
        item: itemRef("toolu_01Agent"),
        outcome: { kind: "done" },
      },
    ]);
  });

  test("compaction starting says compacting, a failed one says so, and its boundary resets the context", () => {
    const status = (fields: object): string =>
      line({
        type: "system",
        subtype: "status",
        session_id: CONVERSATION,
        uuid: "0c1d2e3f-0000-4000-8000-00000000000c",
        ...fields,
      });
    expect(translate(status({ status: "compacting" }))).toEqual([
      { kind: "compacting" },
    ]);
    expect(
      translate(status({ status: null, compact_result: "success" })),
    ).toEqual([]);
    expect(
      translate(status({ status: null, compact_result: "failed" })),
    ).toEqual([{ kind: "compaction-failed" }]);
    const boundary = line({
      type: "system",
      subtype: "compact_boundary",
      session_id: CONVERSATION,
      compact_metadata: {
        trigger: "manual",
        pre_tokens: 900,
        post_tokens: 300,
      },
    });
    expect(translate(boundary)).toEqual([
      { kind: "context-reset", summary: null },
    ]);
  });

  test("a result gives its usage and ends the turn", () => {
    expect(translate(RESULT)).toEqual([
      { kind: "usage", inputTokens: 8, outputTokens: 753 },
      { kind: "turn-ended" },
    ]);
  });

  test("a line that is not JSON, or not Claude Code's, says nothing, and every line reads the same however often", () => {
    expect(translate("not json")).toEqual([]);
    expect(
      translate(
        line({
          type: "control_response",
          response: { subtype: "success", request_id: "tend-stop-1" },
        }),
      ),
    ).toEqual([]);
    const all = [INIT, REPLAY, TOOL_USE, TOOL_DONE, TEXT, RESULT];
    const first = all.map(translate);
    expect([...all].reverse().map(translate).reverse()).toEqual(first);
  });
});

const streamed = (event: object, parent: string | null = null): string =>
  line({
    type: "stream_event",
    event,
    session_id: CONVERSATION,
    parent_tool_use_id: parent,
    uuid: "e0e1e2e3-0000-4000-8000-000000000001",
  });

const MESSAGE_START = streamed({
  type: "message_start",
  message: {
    id: "msg_live",
    type: "message",
    role: "assistant",
    content: [],
    model: "claude-haiku-5-5",
  },
});

const whole = (block: object): string =>
  line({
    type: "assistant",
    message: { id: "msg_live", role: "assistant", content: [block] },
    session_id: CONVERSATION,
    parent_tool_use_id: null,
    uuid: "f0f1f2f3-0000-4000-8000-000000000002",
  });

const reportedModel = (value: string): ProgramEvent => ({
  kind: "facts",
  facts: [{ id: "model", label: "model", value, gauge: null }],
});

describe("Claude Code's stream, read along one run", () => {
  test("thinking and words open as they start, grow with each delta, and close when their block stops, and the whole blocks after them say nothing again", () => {
    const follow = following(NO_SIGNS);
    const thinking = itemRef("msg_live.0");
    const words = itemRef("msg_live.1");
    const heard = [
      MESSAGE_START,
      streamed({
        type: "content_block_start",
        index: 0,
        content_block: { type: "thinking", thinking: "", signature: "" },
      }),
      streamed({
        type: "content_block_delta",
        index: 0,
        delta: { type: "thinking_delta", thinking: "The shelf " },
      }),
      streamed({
        type: "content_block_delta",
        index: 0,
        delta: { type: "thinking_delta", thinking: "is full." },
      }),
      streamed({ type: "content_block_stop", index: 0 }),
      whole({
        type: "thinking",
        thinking: "The shelf is full.",
        signature: "c2ln",
      }),
      streamed({
        type: "content_block_start",
        index: 1,
        content_block: { type: "text", text: "" },
      }),
      streamed({
        type: "content_block_delta",
        index: 1,
        delta: { type: "text_delta", text: "Jam is " },
      }),
      streamed({
        type: "content_block_delta",
        index: 1,
        delta: { type: "text_delta", text: "on the floor." },
      }),
      streamed({ type: "content_block_stop", index: 1 }),
      whole({ type: "text", text: "Jam is on the floor." }),
    ].flatMap(follow);
    expect(heard).toEqual([
      reportedModel("claude-haiku-5-5"),
      { kind: "item-opened", item: thinking, what: { kind: "thinking" } },
      { kind: "text-delta", item: thinking, text: "The shelf " },
      { kind: "text-delta", item: thinking, text: "is full." },
      { kind: "item-closed", item: thinking, outcome: { kind: "done" } },
      { kind: "item-opened", item: words, what: { kind: "message" } },
      { kind: "text-delta", item: words, text: "Jam is " },
      { kind: "text-delta", item: words, text: "on the floor." },
      { kind: "item-closed", item: words, outcome: { kind: "done" } },
    ]);
  });

  test("a tool opens once its call is whole, with its arguments, so it is never named by half its input", () => {
    const follow = following(NO_SIGNS);
    const item = itemRef("toolu_live");
    const block = {
      type: "tool_use",
      id: "toolu_live",
      name: "Bash",
      input: {},
    };
    const heard = [
      MESSAGE_START,
      streamed({ type: "content_block_start", index: 0, content_block: block }),
      streamed({
        type: "content_block_delta",
        index: 0,
        delta: { type: "input_json_delta", partial_json: '{"command":"ls"}' },
      }),
      streamed({ type: "content_block_stop", index: 0 }),
      whole({ ...block, input: { command: "ls" } }),
    ].flatMap(follow);
    expect(heard).toEqual([
      reportedModel("claude-haiku-5-5"),
      {
        kind: "item-opened",
        item,
        what: {
          kind: "call",
          does: "shell",
          name: "Bash",
          title: "Bash",
          gist: "ls",
        },
      },
      { kind: "tool-input", item, input: { command: "ls" } },
    ]);
  });

  test("a message's blocks are named apart from the next message's, a sub-agent's stream says nothing, and lines that are not the stream read as they always do", () => {
    const follow = following(NO_SIGNS);
    const second = streamed({
      type: "message_start",
      message: { id: "msg_next", role: "assistant", content: [] },
    });
    const opening = streamed({
      type: "content_block_start",
      index: 0,
      content_block: { type: "text", text: "Hi" },
    });
    expect([MESSAGE_START, opening].flatMap(follow)).toEqual([
      reportedModel("claude-haiku-5-5"),
      {
        kind: "item-opened",
        item: itemRef("msg_live.0"),
        what: { kind: "message" },
      },
      { kind: "text-delta", item: itemRef("msg_live.0"), text: "Hi" },
    ]);
    expect([second, opening].flatMap(follow)[0]).toEqual({
      kind: "item-opened",
      item: itemRef("msg_next.0"),
      what: { kind: "message" },
    });
    expect(
      follow(
        streamed(
          {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: "x" },
          },
          "toolu_parent",
        ),
      ),
    ).toEqual([]);
    expect(follow(RESULT)).toEqual(translate(RESULT));
    expect(follow(TEXT)).toEqual(translate(TEXT));
  });

  test("each request says how long its prompt cache is kept: an hour, five minutes, the shorter when it wrote both, or unknown when it wrote nothing, and a sub-agent's request says nothing", () => {
    const follow = following(NO_SIGNS);
    const request = (made: object, parent: string | null = null): string =>
      streamed(
        {
          type: "message_start",
          message: {
            id: "msg_cached",
            role: "assistant",
            content: [],
            usage: {
              input_tokens: 3,
              cache_read_input_tokens: 250_000,
              cache_creation_input_tokens: 900,
              cache_creation: made,
            },
          },
        },
        parent,
      );
    expect(
      [
        request({
          ephemeral_1h_input_tokens: 900,
          ephemeral_5m_input_tokens: 0,
        }),
        request({
          ephemeral_1h_input_tokens: 0,
          ephemeral_5m_input_tokens: 900,
        }),
        request({ ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 }),
        request({
          ephemeral_1h_input_tokens: 400,
          ephemeral_5m_input_tokens: 500,
        }),
        request(
          { ephemeral_1h_input_tokens: 900, ephemeral_5m_input_tokens: 0 },
          "toolu_parent",
        ),
      ].flatMap(follow),
    ).toEqual([
      { kind: "cache-kept", forMs: 3_600_000 },
      { kind: "cache-kept", forMs: 300_000 },
      { kind: "cache-kept", forMs: null },
      { kind: "cache-kept", forMs: 300_000 },
    ]);
  });
});

describe("the frames written to Claude Code", () => {
  test("a prompt is one user message of text", () => {
    const frame = (text: string): string => {
      const framed = promptFrame(prompt(text), "id-1");
      return framed.kind === "frame" ? framed.frame : framed.why;
    };
    expect(JSON.parse(frame("put jam on the shelf"))).toEqual({
      type: "user",
      uuid: "id-1",
      message: {
        role: "user",
        content: [{ type: "text", text: "put jam on the shelf" }],
      },
    });
    expect(frame("two\nlines")).not.toContain("\n");
  });

  test("a stop is an interrupt request, and Claude Code's answer to it is read by its id", () => {
    expect(JSON.parse(interruptFrame("tend-stop-1"))).toEqual({
      type: "control_request",
      request_id: "tend-stop-1",
      request: { subtype: "interrupt", cancel_queued: true },
    });
    const success = line({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "tend-stop-1",
        response: { still_queued: [] },
      },
    });
    expect(stopAnswer(success)).toEqual({
      request: "tend-stop-1",
      interrupt: { kind: "accepted" },
    });
    const failed = line({
      type: "control_response",
      response: {
        subtype: "error",
        request_id: "tend-stop-2",
        error: "nothing to interrupt",
      },
    });
    expect(stopAnswer(failed)).toEqual({
      request: "tend-stop-2",
      interrupt: {
        kind: "refused",
        why: "Claude Code would not interrupt its turn: nothing to interrupt",
      },
    });
    expect(stopAnswer(RESULT)).toBeNull();
  });
});

const usageStart = (model: string, usage: object): string =>
  streamed({
    type: "message_start",
    message: {
      id: "msg_used",
      type: "message",
      role: "assistant",
      content: [],
      model,
      usage,
    },
  });

const RECORDED_USAGE = {
  input_tokens: 2,
  cache_creation_input_tokens: 9166,
  cache_read_input_tokens: 19929,
  output_tokens: 1,
};

const MODEL_USAGE = {
  "claude-haiku-4-5-20251001": {
    inputTokens: 904,
    outputTokens: 9,
    cacheReadInputTokens: 0,
    cacheCreationInputTokens: 0,
    costUSD: 0.000949,
    contextWindow: 200000,
  },
  "claude-sonnet-5": {
    inputTokens: 2,
    outputTokens: 6,
    cacheReadInputTokens: 19929,
    cacheCreationInputTokens: 9166,
    costUSD: 0.0407138,
    contextWindow: 1000000,
  },
};

const ended = (fields: object): string =>
  line({
    type: "result",
    subtype: "success",
    is_error: false,
    session_id: CONVERSATION,
    usage: {
      input_tokens: 2,
      cache_creation_input_tokens: 9166,
      cache_read_input_tokens: 19929,
      output_tokens: 6,
    },
    ...fields,
  });

const WARNING = line({
  type: "rate_limit_event",
  rate_limit_info: {
    status: "allowed_warning",
    resetsAt: 1790132400,
    rateLimitType: "seven_day",
    utilization: 0.42,
    isUsingOverage: false,
  },
  uuid: "8b816a7a-7a03-47a1-a2cf-b1f12b9c41bc",
  session_id: CONVERSATION,
});

const REJECTED = line({
  type: "rate_limit_event",
  rate_limit_info: {
    status: "rejected",
    resetsAt: 1789575600,
    rateLimitType: "five_hour",
    utilization: 1,
    isUsingOverage: false,
  },
  uuid: "3f1c9a4e-0000-4000-8000-000000000001",
  session_id: CONVERSATION,
});

const apiError = (error: string, text: string): string =>
  line({
    type: "assistant",
    error,
    is_api_error_message: true,
    message: { role: "assistant", content: [{ type: "text", text }] },
    session_id: CONVERSATION,
    uuid: "a0a1a2a3-0000-4000-8000-000000000003",
  });

const refusalsIn = (lines: readonly string[]): readonly ProgramEvent[] =>
  lines
    .flatMap(following(NO_SIGNS))
    .filter(
      (event) => event.kind === "model-refused" || event.kind === "turn-ended",
    );

describe("Claude Code's facts under the box", () => {
  test("the context counts the cached tokens of the last message against its model's window, and the cost follows it, both at the turn's end", () => {
    const follow = following(NO_SIGNS);
    expect(follow(usageStart("claude-sonnet-5", RECORDED_USAGE))).toEqual([
      reportedModel("claude-sonnet-5"),
    ]);
    expect(
      follow(ended({ total_cost_usd: 0.0416628, modelUsage: MODEL_USAGE })),
    ).toEqual([
      { kind: "usage", inputTokens: 2, outputTokens: 6 },
      {
        kind: "facts",
        facts: [
          {
            id: "model",
            label: "model",
            value: "claude-sonnet-5",
            gauge: null,
          },
          {
            id: "context",
            label: "context",
            value: "29.1k / 1M (3%)",
            gauge: { used: 29_097, size: 1_000_000, percent: 3 },
          },
          { id: "cost", label: "cost", value: "$0.04", gauge: null },
        ],
      },
      { kind: "turn-ended" },
    ]);
  });

  test("a message's last usage is the context, and a model whose window is not known prints its tokens alone; a cost of ten or more is whole dollars", () => {
    const follow = following(NO_SIGNS);
    follow(usageStart("claude-opus-9", RECORDED_USAGE));
    follow(
      streamed({
        type: "message_delta",
        delta: { stop_reason: "end_turn" },
        usage: {
          input_tokens: 4,
          cache_creation_input_tokens: 308,
          cache_read_input_tokens: 58277,
          output_tokens: 146,
        },
      }),
    );
    expect(
      follow(ended({ total_cost_usd: 12.4, modelUsage: MODEL_USAGE })).filter(
        (event) => event.kind === "facts",
      ),
    ).toEqual([
      {
        kind: "facts",
        facts: [
          { id: "model", label: "model", value: "claude-opus-9", gauge: null },
          { id: "context", label: "context", value: "58.6k", gauge: null },
          { id: "cost", label: "cost", value: "$12", gauge: null },
        ],
      },
    ]);
  });

  test("the first reply names its model without waiting for usage, and only a new top-level model changes it", () => {
    const follow = following(NO_SIGNS);
    expect(follow(THINKING)).toEqual([reportedModel("claude-haiku-5-5")]);
    expect(follow(MESSAGE_START)).toEqual([]);
    expect(
      follow(
        line({
          type: "assistant",
          parent_tool_use_id: "tool_1",
          message: { model: "child" },
        }),
      ),
    ).toEqual([]);
    expect(
      follow(line({ type: "assistant", message: { model: "<synthetic>" } })),
    ).toEqual([]);
    expect(follow(usageStart("claude-opus-9-20261101", {}))).toEqual([
      reportedModel("claude-opus-9"),
    ]);
  });

  test("a completed message can supply a missing model without replaying words or replacing a newer model", () => {
    const follow = following(NO_SIGNS);
    follow(streamed({ type: "message_start", message: { id: "first" } }));
    const completed = line({
      type: "assistant",
      uuid: "reply",
      message: {
        id: "first",
        model: "claude-sonnet-5",
        content: [{ type: "text", text: "Hello" }],
      },
    });
    expect(follow(completed)).toEqual([reportedModel("claude-sonnet-5")]);
    follow(MESSAGE_START);
    expect(follow(completed)).toEqual([]);
  });

  test("the model the last message ran on is a fact of its own, by the one short-name rule", () => {
    const follow = following(NO_SIGNS);
    follow(usageStart("claude-opus-9-20261101", RECORDED_USAGE));
    expect(
      follow(ended({ total_cost_usd: 0.04, modelUsage: MODEL_USAGE })).flatMap(
        (event) =>
          event.kind === "facts"
            ? event.facts.filter((fact) => fact.id === "model")
            : [],
      ),
    ).toEqual([
      { id: "model", label: "model", value: "claude-opus-9", gauge: null },
    ]);
  });

  test("a turn that names no usage and no cost says no facts, and a sub-agent's usage is not the context", () => {
    const follow = following(NO_SIGNS);
    follow(
      streamed(
        {
          type: "message_start",
          message: {
            id: "msg_sub",
            role: "assistant",
            content: [],
            model: "claude-sonnet-5",
            usage: RECORDED_USAGE,
          },
        },
        "toolu_parent",
      ),
    );
    expect(follow(RESULT)).toEqual(translate(RESULT));
  });
});

describe("Claude Code's usage limits", () => {
  const weekly = (status: string, resetsAt: number) =>
    line({
      type: "rate_limit_event",
      rate_limit_info: { status, rateLimitType: "seven_day", resetsAt },
    });
  const rejected = weekly("rejected", 1790132400);
  const words = "You've hit your weekly limit";
  const blocked = [rejected, apiError("rate_limit", words)];

  test("a current allowance, warning or completed reply supersedes an earlier refusal and its words", () => {
    for (const answer of [weekly("allowed", 1790132400), WARNING, THINKING])
      expect(refusalsIn([...blocked, answer, ended({})])).toEqual([
        { kind: "turn-ended" },
      ]);
    expect(
      refusalsIn([...blocked, WARNING, REJECTED, ended({})])[0],
    ).toMatchObject({
      refusal: { window: "five_hour", reason: null },
      said: null,
    });
  });

  test("undated or older reports, a different allowance or a replay cannot undo a current rejection", () => {
    for (const other of [
      line({
        type: "rate_limit_event",
        rate_limit_info: { status: "rejected", rateLimitType: "seven_day" },
      }),
      line({
        type: "rate_limit_event",
        rate_limit_info: { status: "allowed", rateLimitType: "seven_day" },
      }),
      weekly("allowed", 1789575600),
      line({
        type: "rate_limit_event",
        rate_limit_info: { status: "allowed", rateLimitType: "five_hour" },
      }),
      line({ type: "assistant", isReplay: true, message: { model: "prior" } }),
      line({
        type: "assistant",
        parent_tool_use_id: "child",
        message: { model: "child" },
      }),
    ])
      expect(refusalsIn([...blocked, other, ended({})])[0]).toMatchObject({
        refusal: {
          window: "seven_day",
          reason: words,
          resets: "2026-09-23T03:00:00.000Z",
        },
      });
  });

  test("expired, replayed and child reports cannot refuse the parent's turn", () => {
    for (const report of [
      weekly("rejected", 1),
      line({
        type: "rate_limit_event",
        isReplay: true,
        rate_limit_info: { status: "rejected", rateLimitType: "seven_day" },
      }),
      line({
        type: "assistant",
        parent_tool_use_id: "child",
        error: "rate_limit",
        message: { content: [{ type: "text", text: words }] },
      }),
    ])
      expect(refusalsIn([report, ended({})])).toEqual([{ kind: "turn-ended" }]);
  });

  test("a rejection that expired while waiting for the result cannot start another hold", () => {
    const clock = manualClock(FAKE_START);
    const follow = followClaude(NO_SIGNS, clock);
    follow(weekly("rejected", clock.now() / 1000 + 1));
    clock.advance(1000);
    expect(
      follow(ended({})).some((event) => event.kind === "model-refused"),
    ).toBe(false);
  });

  test("a generic 429 is a short rate limit unless the provider also rejected a quota window", () => {
    for (const error of [
      apiError("rate_limit", "429 Too Many Requests"),
      apiError("unknown", "API Error: 429 slow down"),
      apiError("rate_limit", "API Error: Request rejected (429)"),
      apiError("rate_limit", "Rate limit exceeded"),
    ]) {
      expect(refusalsIn([error, ended({})])[0]).toMatchObject({
        refusal: { kind: "rate-limited", resets: null },
      });
      for (const reports of [
        [rejected, error],
        [error, rejected],
      ])
        expect(refusalsIn([...reports, ended({})])[0]).toMatchObject({
          refusal: {
            kind: "spent",
            window: "seven_day",
            resets: "2026-09-23T03:00:00.000Z",
          },
        });
    }
  });

  test("a failed result can report throttling, but quoting the same text in a successful answer cannot", () => {
    const text = "API Error: 429 Too Many Requests";
    expect(
      refusalsIn([
        ended({
          subtype: "error_during_execution",
          is_error: true,
          errors: [text],
        }),
        ended({ result: text }),
      ]),
    ).toEqual([
      {
        kind: "model-refused",
        refusal: { kind: "rate-limited", resets: null },
        said: text,
      },
      { kind: "turn-ended" },
      { kind: "turn-ended" },
    ]);
  });

  test("an allowed window reports availability, with a warning only when it names the share used", () => {
    expect(following(NO_SIGNS)(WARNING)).toEqual([
      {
        kind: "limit-warning",
        window: WindowName.spelled("seven_day"),
        utilization: 0.42,
        resets: "2026-09-23T03:00:00.000Z",
      },
    ]);
    expect(
      following(NO_SIGNS)(
        line({
          type: "rate_limit_event",
          rate_limit_info: {
            status: "allowed",
            resetsAt: 1790132400,
            rateLimitType: "seven_day",
          },
        }),
      ),
    ).toEqual([
      {
        kind: "limit-allowed",
        window: WindowName.spelled("seven_day"),
        resets: "2026-09-23T03:00:00.000Z",
      },
    ]);
    expect(
      following(NO_SIGNS)(
        line({ type: "rate_limit_event", rate_limit_info: {} }),
      ),
    ).toEqual([]);
    expect(
      following(NO_SIGNS)(
        line({
          type: "rate_limit_event",
          rate_limit_info: {
            status: "allowed_warning",
            rateLimitType: "seven_day",
          },
        }),
      ),
    ).toEqual([
      {
        kind: "limit-allowed",
        window: WindowName.spelled("seven_day"),
        resets: null,
      },
    ]);
  });

  test("rejected (UNVERIFIED: never recorded) refuses the turn as a spent window with its reset, once, before the turn ends", () => {
    expect(refusalsIn([REJECTED, ended({})])).toEqual([
      {
        kind: "model-refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("five_hour"),
          resets: "2026-09-16T16:20:00.000Z",
          reason: null,
        },
        said: null,
      },
      { kind: "turn-ended" },
    ]);
    expect(
      refusalsIn([
        line({
          type: "rate_limit_event",
          rate_limit_info: { status: "rejected" },
        }),
        ended({}),
      ])[0],
    ).toEqual({
      kind: "model-refused",
      refusal: {
        kind: "spent",
        window: WindowName.spelled("usage"),
        resets: null,
        reason: null,
      },
      said: null,
    });
  });

  const fiveAllowed = line({
    type: "rate_limit_event",
    rate_limit_info: {
      status: "allowed",
      rateLimitType: "five_hour",
      resetsAt: 1789575600,
    },
  });
  const compactionError = (compact_error: string) =>
    line({
      type: "system",
      subtype: "status",
      status: null,
      compact_result: "failed",
      compact_error,
    });
  const terminalError = (result: string) =>
    ended({ subtype: "error_during_execution", is_error: true, result });
  const spending = "You've hit your individual spend limit";
  const compactSpend = `Error during compaction: ${spending}`;

  test.each([false, true])(
    "compaction spending survives a rejected five-hour window, matching allowance: %s",
    (allows) => {
      const compact = compactionError(compactSpend);
      for (const frames of [
        [REJECTED, compact],
        [compact, REJECTED],
      ])
        expect(
          refusalsIn([...frames, ...(allows ? [fiveAllowed] : []), ended({})]),
        ).toEqual([
          {
            kind: "model-refused",
            refusal: { kind: "spend-limit" },
            said: compactSpend,
          },
          { kind: "turn-ended" },
        ]);
    },
  );

  test("a failed terminal login overrides the window and its earlier explanation", () => {
    for (const frames of [[REJECTED], blocked])
      expect(refusalsIn([...frames, terminalError("Login expired")])).toEqual([
        { kind: "model-refused", refusal: { kind: "signed-out" }, said: null },
        { kind: "turn-ended" },
      ]);
  });

  test("a terminal result and each reported error contribute their strongest evidence", () => {
    const login = {
      kind: "model-refused",
      refusal: { kind: "signed-out" },
      said: null,
    } as const;
    for (const terminal of [
      { errors: ["429 Too many requests"], result: "Login expired" },
      { errors: ["request failed", spending], result: "Login expired" },
    ])
      expect(
        refusalsIn([
          REJECTED,
          ended({
            subtype: "error_during_execution",
            is_error: true,
            ...terminal,
          }),
        ]),
      ).toEqual([login, { kind: "turn-ended" }]);
    expect(
      refusalsIn([
        REJECTED,
        ended({
          subtype: "error_during_execution",
          is_error: true,
          errors: ["request failed", spending],
        }),
      ]),
    ).toEqual([
      {
        kind: "model-refused",
        refusal: { kind: "spend-limit" },
        said: spending,
      },
      { kind: "turn-ended" },
    ]);
  });

  test.each([
    ["unknown", "API Error: 529 overloaded_error", "overloaded"],
    ["authentication_failed", "Please run /login", "signed-out"],
  ] as const)(
    "an initial %s refusal emits no assistant output",
    (error, text, kind) => {
      const follow = following(NO_SIGNS);
      expect(follow(apiError(error, text))).toEqual([]);
      expect(follow(ended({}))).toContainEqual({
        kind: "model-refused",
        refusal: { kind },
        said: null,
      });
    },
  );

  test("a refusal does not hide a tool call in the same assistant message", () => {
    const follow = following(NO_SIGNS);
    const events = follow(
      line({
        type: "assistant",
        error: "server_error",
        uuid: "failure",
        message: {
          content: [
            { type: "tool_use", id: "put", name: "shelf_put", input: {} },
            { type: "text", text: "API Error: 529 overloaded_error" },
          ],
        },
      }),
    );
    expect(events.map((event) => event.kind)).toEqual([
      "item-opened",
      "tool-input",
    ]);
  });

  test("authentication outranks throttling and spending in every failure source", () => {
    const login = apiError("authentication_failed", "Please run /login");
    const throttle = apiError("rate_limit", "429 Too many requests");
    for (const frames of [
      [login, throttle, ended({})],
      [login, compactionError(compactSpend), ended({})],
      [
        REJECTED,
        compactionError("Error during compaction: Login expired"),
        fiveAllowed,
        ended({}),
      ],
      [apiError("rate_limit", spending), terminalError("Login expired")],
      [
        throttle,
        ended({
          subtype: "error_during_execution",
          is_error: true,
          errors: ["Login expired"],
        }),
      ],
    ])
      expect(refusalsIn(frames)).toEqual([
        { kind: "model-refused", refusal: { kind: "signed-out" }, said: null },
        { kind: "turn-ended" },
      ]);
  });

  test("a spending error keeps its words across weaker assistant and terminal errors", () => {
    const throttle = apiError("rate_limit", "429 Too many requests");
    for (const [frames, said] of [
      [
        [REJECTED, compactionError(compactSpend), throttle, ended({})],
        compactSpend,
      ],
      [[REJECTED, terminalError(spending)], spending],
      [
        [REJECTED, apiError("unknown", spending), fiveAllowed, ended({})],
        spending,
      ],
    ] as const)
      expect(refusalsIn(frames)).toEqual([
        { kind: "model-refused", refusal: { kind: "spend-limit" }, said },
        { kind: "turn-ended" },
      ]);
  });

  test("an individual spend limit in the compaction failure alone refuses the turn, but ordinary compaction errors do not", () => {
    const words =
      "Error during compaction: You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your 5-hour limit resets 9pm";

    expect(
      refusalsIn([
        compactionError(words),
        ended({}),
        compactionError("too_few_groups"),
        ended({}),
      ]),
    ).toEqual([
      { kind: "model-refused", refusal: { kind: "spend-limit" }, said: words },
      { kind: "turn-ended" },
      { kind: "turn-ended" },
    ]);
  });

  test("a refusal is said for the turn that heard it alone, and the next turn ends refusing nothing", () => {
    expect(
      refusalsIn([REJECTED, ended({}), ended({})]).map((event) => event.kind),
    ).toEqual(["model-refused", "turn-ended", "turn-ended"]);
  });

  test("the provider's rate_limit words are the reason, kept on the limit the turn already reported, whichever came first, and said whole on the refusal, never as the agent's words", () => {
    const words =
      "You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your 5-hour limit resets 11:20am (UTC)";
    const reason = "You've hit your individual spend limit";
    const spent: ProgramEvent = {
      kind: "model-refused",
      refusal: {
        kind: "spent",
        window: WindowName.spelled("five_hour"),
        resets: "2026-09-16T16:20:00.000Z",
        reason,
      },
      said: words,
    };
    for (const status of ["allowed", "allowed_warning"]) {
      const allowance = line({
        type: "rate_limit_event",
        rate_limit_info: {
          status,
          rateLimitType: "five_hour",
          resetsAt: 1789575600,
          utilization: 0.8,
        },
      });
      expect(
        refusalsIn([
          REJECTED,
          apiError("rate_limit", words),
          allowance,
          ended({}),
        ]),
      ).toEqual([spent, { kind: "turn-ended" }]);
    }
    expect(
      refusalsIn([REJECTED, apiError("rate_limit", words), ended({})]),
    ).toEqual([spent, { kind: "turn-ended" }]);
    expect(
      [REJECTED, apiError("rate_limit", words), ended({})]
        .flatMap(following(NO_SIGNS))
        .filter(
          (event) =>
            event.kind === "item-opened" || event.kind === "text-delta",
        ),
    ).toEqual([]);
    expect(
      refusalsIn([apiError("rate_limit", words), REJECTED, ended({})]),
    ).toEqual([spent, { kind: "turn-ended" }]);
    expect(refusalsIn([apiError("rate_limit", words), ended({})])[0]).toEqual({
      kind: "model-refused",
      refusal: {
        kind: "spent",
        window: WindowName.spelled("usage"),
        resets: null,
        reason,
      },
      said: words,
    });
  });

  const EXPIRED_SIGN_IN_TEXTS = [
    "Not logged in · Please run /login",
    "Login expired · Please run /login",
    "OAuth token revoked · Please run /login",
    "Authentication required · Sign in again to continue",
    "Failed to authenticate: OAuth session expired and could not be refreshed",
    'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired. Please obtain a new token or refresh your existing token."}}',
    'API Error: 403 {"type":"error","error":{"type":"permission_error","message":"OAuth token has been revoked"}}',
    'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"Invalid bearer token"}}',
  ];

  test("an assistant error saying the sign-in expired, or authentication_failed, or a failed result saying so, is signed out, once a turn", () => {
    const signedOut: ProgramEvent[] = [
      { kind: "model-refused", refusal: { kind: "signed-out" }, said: null },
      { kind: "turn-ended" },
    ];
    const login = apiError("authentication_failed", "Please run /login");
    const allowed = line({
      type: "rate_limit_event",
      rate_limit_info: {
        status: "allowed",
        rateLimitType: "five_hour",
        resetsAt: 1789575600,
      },
    });
    for (const frames of [
      [REJECTED, login],
      [login, REJECTED],
    ])
      expect(refusalsIn([...frames, allowed, ended({})])).toEqual(signedOut);
    for (const text of EXPIRED_SIGN_IN_TEXTS)
      expect(refusalsIn([apiError("unknown", text), ended({})])).toEqual(
        signedOut,
      );
    expect(
      refusalsIn([
        apiError("authentication_failed", "Please run /login"),
        ended({}),
      ]),
    ).toEqual(signedOut);
    for (const text of EXPIRED_SIGN_IN_TEXTS)
      expect(
        refusalsIn([
          ended({
            subtype: "error_during_execution",
            is_error: true,
            errors: [text],
          }),
        ]),
      ).toEqual(signedOut);
    const text = "Login expired · Please run /login";
    expect(
      refusalsIn([
        apiError("authentication_failed", text),
        ended({
          subtype: "error_during_execution",
          is_error: true,
          result: text,
        }),
      ]),
    ).toEqual(signedOut);
  });

  test("an API error a spent sign names, through a proxy, spends the budget window keeping the provider's message, read live from the signs", () => {
    const litellm =
      'API Error: 422 {"message":"Budget has been exceeded! Key=example-local-key (sk-...DEMO) Current cost: 10.0, Max budget: 10.0","type":"budget_exceeded","param":null,"code":"422"}';
    let signs: readonly SpentSign[] = [];
    const refused = (...more: readonly string[]): readonly ProgramEvent[] =>
      [apiError("unknown", litellm), ...more, ended({})]
        .flatMap(following(() => signs))
        .filter((event) => event.kind === "model-refused");
    expect(refused()).toEqual([]);
    signs = [{ status: 422, says: "budget_exceeded" }];
    expect(refused(REJECTED)).toEqual(refused());
    expect(
      refused(apiError("rate_limit", "You've hit your weekly limit")),
    ).toEqual(refused());
    expect(refused()).toEqual([
      {
        kind: "model-refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("budget"),
          resets: null,
          reason: "Budget has been exceeded",
        },
        said: litellm,
      },
    ]);
  });

  test("a model the API says is missing or a 5xx is a server error, an overloaded API is overloaded, and a plain API error or another process refreshing the login refuses nothing", () => {
    const refusalOf = (error: string, text: string) =>
      refusalsIn([apiError(error, text), ended({})]).filter(
        (event) => event.kind === "model-refused",
      );
    expect(
      refusalOf(
        "unknown",
        'API Error: 404 {"type":"error","error":{"type":"not_found_error","message":"model: claude-opus-9"}}',
      ),
    ).toEqual([
      { kind: "model-refused", refusal: { kind: "server-error" }, said: null },
    ]);
    expect(
      refusalOf(
        "unknown",
        "There's an issue with the selected model (claude-opus-9). It may not exist or you may not have access to it. Run /model to pick a different model.",
      ),
    ).toEqual([
      { kind: "model-refused", refusal: { kind: "server-error" }, said: null },
    ]);
    expect(
      refusalOf("server_error", "API Error: 500 Internal server error"),
    ).toEqual([
      { kind: "model-refused", refusal: { kind: "server-error" }, said: null },
    ]);
    expect(
      refusalOf(
        "unknown",
        'API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
      ),
    ).toEqual([
      { kind: "model-refused", refusal: { kind: "overloaded" }, said: null },
    ]);
    expect(
      refusalOf("invalid_request", "API Error: 400 prompt is too long"),
    ).toEqual([]);
    expect(
      refusalOf(
        "unknown",
        "Could not refresh your login because another Claude Code process is refreshing it (or exited mid-refresh) · Try again in a minute",
      ),
    ).toEqual([]);
  });

  test('a result whose stop reason is a refusal is a refused request (no recording holds one: built from the result frame the old Claude Code adapter read, stop_reason "refusal"), and one that ended its turn refuses nothing', () => {
    expect(refusalsIn([ended({ stop_reason: "refusal", result: "" })])).toEqual(
      [
        {
          kind: "model-refused",
          refusal: { kind: "content-refused" },
          said: null,
        },
        { kind: "turn-ended" },
      ],
    );
    expect(refusalsIn([ended({ stop_reason: "end_turn" })])).toEqual([
      { kind: "turn-ended" },
    ]);
  });

  test("a refused request that was also spent says spent, the limit being what moves it first", () => {
    expect(
      refusalsIn([REJECTED, ended({ stop_reason: "refusal" })])[0],
    ).toEqual({
      kind: "model-refused",
      refusal: {
        kind: "spent",
        window: WindowName.spelled("five_hour"),
        resets: "2026-09-16T16:20:00.000Z",
        reason: null,
      },
      said: null,
    });
  });
});

describe("Claude Code's compaction summary", () => {
  const BOUNDARY = line({
    type: "system",
    subtype: "compact_boundary",
    session_id: CONVERSATION,
    uuid: "20285f5b-ac0e-404f-a13d-2d14dbc1942d",
    compact_metadata: {
      trigger: "manual",
      pre_tokens: 29455,
      post_tokens: 1962,
    },
  });
  const SUMMARY =
    "This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.\n\nSummary:\n1. Primary Request and Intent:\n   - Us…";
  const SUMMARIZED = line({
    type: "user",
    message: { role: "user", content: SUMMARY },
    session_id: CONVERSATION,
    parent_tool_use_id: null,
    uuid: "8722d3aa-37c1-48db-bb7f-e2daacd2bc4d",
    isReplay: false,
    isSynthetic: true,
  });
  const ECHO = line({
    type: "user",
    message: {
      role: "user",
      content: "<local-command-stdout>Compacted </local-command-stdout>",
    },
    session_id: CONVERSATION,
    parent_tool_use_id: null,
    uuid: "bc7f6021-9ecf-44ca-ae9a-24d16c86ef1e",
    isReplay: true,
  });
  const DONE = ended({
    local_command: "compact",
    num_turns: 0,
    usage: {
      input_tokens: 0,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      output_tokens: 0,
    },
  });

  test("the recorded boundary resets the context with the user message after it as the summary, and the echo after that is no second summary", () => {
    const follow = following(NO_SIGNS);
    expect([BOUNDARY, SUMMARIZED, ECHO].flatMap(follow)).toEqual([
      { kind: "context-reset", summary: SUMMARY },
      ...translate(ECHO),
    ]);
    expect(follow(DONE).map((event) => event.kind)).toEqual([
      "usage",
      "turn-ended",
    ]);
  });

  test("a boundary with no summary after it resets the context with none, before what came next", () => {
    expect(
      [BOUNDARY, DONE]
        .flatMap(following(NO_SIGNS))
        .map((event) => (event.kind === "context-reset" ? event : event.kind)),
    ).toEqual([
      { kind: "context-reset", summary: null },
      "usage",
      "turn-ended",
    ]);
    expect([BOUNDARY, ECHO].flatMap(following(NO_SIGNS))).toEqual([
      { kind: "context-reset", summary: null },
      ...translate(ECHO),
    ]);
  });

  test("read alone, a boundary resets the context with no summary", () => {
    expect(translate(BOUNDARY)).toEqual([
      { kind: "context-reset", summary: null },
    ]);
  });
});

describe("a codemode program", () => {
  const CODE =
    'const a = await tool("Read", {})\nawait tools.tend.shelf_put({})\nreturn a.text';
  const block = {
    type: "tool_use",
    id: "toolu_cm",
    name: "mcp__codemode__run",
    input: { code: CODE },
  };
  const item = itemRef("toolu_cm");
  const answered = (content: string, isError: boolean): string =>
    line({
      type: "user",
      message: {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "toolu_cm",
            content,
            ...(isError ? { is_error: true } : {}),
          },
        ],
      },
      parent_tool_use_id: null,
      session_id: CONVERSATION,
    });

  test("opens with its code and the calls its code makes, read from the code", () => {
    expect(translate(whole(block))).toEqual([
      {
        kind: "item-opened",
        item,
        what: {
          kind: "call",
          does: "codemode",
          name: "mcp__codemode__run",
          title: "mcp__codemode__run",
          gist: CODE,
        },
      },
      { kind: "tool-input", item, input: { code: CODE } },
      {
        kind: "inner-calls",
        item,
        calls: [
          { tool: "Read", given: {} },
          { tool: "tend.shelf_put", given: {} },
        ],
        from: "code",
      },
    ]);
  });

  test("its result names the calls it really made, counted, and its output is the whole report", () => {
    const report =
      "jam\n\nlog:\nput\n\ntool calls: Read ×2, mcp__tend_00__shelf_put";
    expect(translate(answered(report, false))).toEqual([
      {
        kind: "inner-calls",
        item,
        calls: [
          { tool: "Read", given: null },
          { tool: "Read", given: null },
          { tool: "mcp__tend_00__shelf_put", given: null },
        ],
        from: "ran",
      },
      { kind: "tool-output", item, output: { kind: "whole", text: report } },
      { kind: "item-closed", item, outcome: { kind: "done" } },
    ]);
    expect(
      translate(
        answered(
          "<tool_use_error>The program failed: boom\n\ntool calls: Read</tool_use_error>",
          true,
        ),
      )[0],
    ).toEqual({
      kind: "inner-calls",
      item,
      calls: [{ tool: "Read", given: null }],
      from: "ran",
    });
    expect(
      translate(answered("(no value returned)", false)).map(
        (event) => event.kind,
      ),
    ).toEqual(["tool-output", "item-closed"]);
  });

  const preview = () => {
    const follow = following(NO_SIGNS);
    follow(MESSAGE_START);
    follow(
      streamed({
        type: "content_block_start",
        index: 0,
        content_block: { ...block, input: {} },
      }),
    );
    return (piece: string) =>
      follow(
        streamed({
          type: "content_block_delta",
          index: 0,
          delta: { type: "input_json_delta", partial_json: piece },
        }),
      );
  };

  test("keeps up with a long argument arriving a few characters at a time", () => {
    const append = preview();
    append('{"code":"tools.write({content:\'');
    const pieces = Array.from({ length: 8192 }, () => "a paragraph ");
    const start = performance.now();
    expect(pieces.flatMap(append)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(append("'})")).toEqual([
      {
        kind: "inner-calls",
        item,
        calls: [{ tool: "write", given: { content: pieces.join("") } }],
        from: "code",
      },
    ]);
  });

  test("recognizes calls and arguments at the same character as a whole program", () => {
    const append = preview();
    expect(append('{"co')).toEqual([]);
    expect(append('de": "')).toEqual([
      { kind: "tool-input", item, input: { code: "" } },
    ]);
    let code = "";
    let previous = "[]";
    const program = [
      'tool("Read", {path:"a"})',
      "tools.b.c({n:[1]})",
      'tools["d"]()',
      "tool('e')",
      "tool(`f`)",
      "tools.g({]",
      "tools.h({)",
    ].join("; ");
    for (const char of program) {
      code += char;
      const calls = callsInCode(code);
      const said = JSON.stringify(calls);
      expect(append(JSON.stringify(char).slice(1, -1))).toEqual(
        said === previous
          ? []
          : [{ kind: "inner-calls", item, calls, from: "code" }],
      );
      previous = said;
    }
  });

  test("joins split escapes, emits a single update across lines and stops at the closing quote", () => {
    const append = preview();
    expect(append('{"x":0,"code":"a\\')).toEqual([
      { kind: "tool-input", item, input: { code: "a" } },
    ]);
    expect(append('"\\ud83d\\u')).toEqual([]);
    expect(append('de00\\n\\u000aend"')).toEqual([
      { kind: "tool-input", item, input: { code: 'a"😀\n\nend' } },
    ]);
    expect(append(',"code":"\\ntools.extra()"}')).toEqual([]);
  });

  test("a malformed escape ends the preview even when more lines follow", () => {
    const append = preview();
    append('{"code":"start\\u');
    expect(append("00zz\\ntools.extra()")).toEqual([]);
    expect(append('\\n"}')).toEqual([]);
  });

  test("streams its code in as it is written, says the code again at each new line and the calls seen so far when they change, and opens once", () => {
    const follow = following(NO_SIGNS);
    const heard = [
      MESSAGE_START,
      streamed({
        type: "content_block_start",
        index: 0,
        content_block: { ...block, input: {} },
      }),
      streamed({
        type: "content_block_delta",
        index: 0,
        delta: {
          type: "input_json_delta",
          partial_json: '{"code": "const a = await tool(\\"Re',
        },
      }),
      streamed({
        type: "content_block_delta",
        index: 0,
        delta: { type: "input_json_delta", partial_json: 'ad\\", {})\\u0' },
      }),
      streamed({
        type: "content_block_delta",
        index: 0,
        delta: { type: "input_json_delta", partial_json: '00a"}' },
      }),
      streamed({ type: "content_block_stop", index: 0 }),
    ].flatMap(follow);
    expect(heard).toEqual([
      reportedModel("claude-haiku-5-5"),
      {
        kind: "item-opened",
        item,
        what: {
          kind: "call",
          does: "codemode",
          name: "mcp__codemode__run",
          title: "mcp__codemode__run",
          gist: "",
        },
      },
      { kind: "tool-input", item, input: { code: 'const a = await tool("Re' } },
      {
        kind: "inner-calls",
        item,
        calls: [{ tool: "Read", given: {} }],
        from: "code",
      },
      {
        kind: "tool-input",
        item,
        input: { code: 'const a = await tool("Read", {})\n' },
      },
    ]);
  });
});

describe("a file Claude Code changed", () => {
  const item = itemRef("toolu_w");
  const result = (isError: boolean, patch: unknown): string =>
    line({
      type: "user",
      message: {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "toolu_w",
            content: "File updated",
            ...(isError ? { is_error: true } : {}),
          },
        ],
      },
      tool_use_result: {
        type: "update",
        filePath: "/w/a.ts",
        structuredPatch: patch,
      },
      parent_tool_use_id: null,
      session_id: CONVERSATION,
    });
  const HUNK = {
    oldStart: 3,
    oldLines: 2,
    newStart: 3,
    newLines: 2,
    lines: [" keep", "-old", "+new"],
  };

  test("reads as the lines its patch changed, numbered where they sit in the file, before its output", () => {
    expect(translate(result(false, [HUNK]))).toEqual([
      {
        kind: "tool-edits",
        item,
        edits: [
          {
            kind: "numbered",
            path: "/w/a.ts",
            diff: "@@ -3,2 +3,2 @@\n keep\n-old\n+new",
          },
        ],
      },
      {
        kind: "tool-output",
        item,
        output: { kind: "whole", text: "File updated" },
      },
      { kind: "item-closed", item, outcome: { kind: "done" } },
    ]);
  });

  test("a refused change, a new file's empty patch or a hunk without its numbers says no changed lines", () => {
    for (const heard of [
      result(true, [HUNK]),
      result(false, []),
      result(false, [{ ...HUNK, oldStart: "3" }]),
    ])
      expect(
        translate(heard).some((event) => event.kind === "tool-edits"),
      ).toBe(false);
  });
});

test("a limit met before the model answers does not count, nor do its words for one met after", () => {
  const follow = following(NO_SIGNS);
  const met = line({
    type: "rate_limit_event",
    rate_limit_info: { status: "rejected", rateLimitType: "five_hour" },
  });
  const words = line({
    type: "assistant",
    error: "rate_limit",
    message: { id: "first", content: [{ type: "text", text: "Limit one" }] },
  });
  const answers = line({
    type: "stream_event",
    event: { type: "message_start", message: { id: "second" } },
  });
  const result = line({ type: "result", subtype: "success" });
  const refusedIn = (...lines: readonly string[]) =>
    lines
      .flatMap(follow)
      .flatMap((event) => (event.kind === "model-refused" ? [event.said] : []));
  expect([
    refusedIn(met, words, answers, result),
    refusedIn(met, words, answers, met, result),
  ]).toEqual([[], [null]]);
});
