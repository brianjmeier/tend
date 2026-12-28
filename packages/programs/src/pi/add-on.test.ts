import { afterAll, describe, expect, test } from "bun:test";
import { NO_SIGNS } from "../spent";

import { realWorld } from "../../../world/src/real";
import { itemRef, type Hook } from "../index";
import { hookAnswer, hookBlocked } from "./hook";
import { addOn } from "./launch";
import { LAST_REPLY_KEY } from "./pace";
import { translating } from "./translate";

const SERVER = "tend_00112233445566ff";
const MCP = { command: "/tend/bin/bun", args: ["mcp"], env: {} };
const PATIENCE_MS = 800;
const NOWHERE = "/nonexistent/tend-pi-hook";
const GUIDANCE =
  "You are a Tendy.\n\nTend's tools are at `mcp__tend_00112233445566ff__<tool>`.\n";

type Judged = { readonly block: true; readonly reason: string } | undefined;
type ToolCall = (event: object, ctx: object) => Promise<Judged>;
type Handler = (event: object, ctx: object) => unknown;

const world = realWorld();
const folder = `${(world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, "")}/tend-pi-add-on-${world.ids.mint()}`;

afterAll(() => world.files.remove(folder));

const script = (source: string): Hook => ({
  command: process.execPath,
  args: ["-e", source],
  env: {},
});

const printing = (stdout: string, code: number): Hook =>
  script(
    `process.stdout.write(${JSON.stringify(stdout)}); process.exit(${code})`,
  );

const runFolder = (): string => `${folder}/${world.ids.mint()}`;

const handlersOf = async (
  hook: Hook,
  run: string = runFolder(),
): Promise<ReadonlyMap<string, Handler>> => {
  const path = `${run}/tend.ts`;
  await world.files.writeAtomic(
    path,
    new TextEncoder().encode(
      addOn(SERVER, MCP, hook, run, GUIDANCE, PATIENCE_MS),
    ),
  );
  const handlers = new Map<string, Handler>();
  const pi = {
    registerMcpServer: () => {},
    on: (name: string, handler: Handler) => {
      handlers.set(name, handler);
    },
  };
  const loaded = (await import(path)) as {
    readonly default: (pi: unknown) => void;
  };
  loaded.default(pi);
  return handlers;
};

const held = async (hook: Hook): Promise<ToolCall> =>
  (await handlersOf(hook)).get("tool_call") as ToolCall;

const bash = (command: string) => ({
  type: "tool_call",
  toolCallId: "call_1",
  toolName: "bash",
  input: { command },
});

const asked = async (
  hook: Hook,
  event: object = bash("true"),
): Promise<Judged> => (await held(hook))(event, { cwd: "/work/tendy" });

const blockedRow = (reason: string) =>
  translating(NO_SIGNS)(
    JSON.stringify({
      type: "tool_execution_end",
      toolCallId: "call_1",
      toolName: "bash",
      result: { content: [{ type: "text", text: reason }] },
      isError: true,
    }),
  ).filter((event) => event.kind === "item-closed");

describe("Tend's add-on holds every one of Pi's tool calls on the plan's hook", () => {
  test("sends the hook the call's tool, input and folder, and lets it run when the hook allows it", async () => {
    const echoed = await asked(
      script(
        "const q = await Bun.stdin.text(); process.stdout.write(JSON.stringify({ block: true, reason: q }))",
      ),
    );
    expect(JSON.parse(echoed?.reason ?? "")).toEqual({
      tool: "bash",
      input: { command: "true" },
      cwd: "/work/tendy",
    });
    expect(
      await asked(printing(hookAnswer({ kind: "allow" }).stdout, 0)),
    ).toBeUndefined();
  });

  test("starts the helper in the run's own folder, so a checkout deleted under Pi never takes the gate down, and still names the call's folder", async () => {
    const run = runFolder();
    const where = script(
      `const { realpathSync } = await import("node:fs"); const q = JSON.parse(await Bun.stdin.text()); process.stdout.write(JSON.stringify({ block: true, reason: JSON.stringify([realpathSync(process.cwd()) === realpathSync(${JSON.stringify(run)}), q.cwd]) }))`,
    );
    const judged = await (
      (await handlersOf(where, run)).get("tool_call") as ToolCall
    )(bash("true"), { cwd: "/work/tendy" });
    expect(JSON.parse(judged?.reason ?? "")).toEqual([true, "/work/tendy"]);
  });

  test("blocks on the gate's refusal with its reason, which reads as a blocked tool row", async () => {
    const judged = await asked(
      printing(
        hookAnswer({ kind: "refuse", reason: "the gate refused this command" })
          .stdout,
        0,
      ),
    );
    expect(judged).toEqual({
      block: true,
      reason: "Tend's gate: the gate refused this command",
    });
    expect(blockedRow(judged!.reason)).toEqual([
      {
        kind: "item-closed",
        item: itemRef("call_1"),
        outcome: {
          kind: "blocked",
          why: "Tend's gate: the gate refused this command",
        },
      },
    ]);
  });

  test("blocks with the helper's words when the helper could not ask the gate", async () => {
    const said = hookBlocked("Tend could not be reached: no socket");
    const judged = await asked(printing(said.stdout, said.code));
    expect(judged?.reason).toBe(
      "Tend's gate could not judge this call, so it was blocked: Tend could not be reached: no socket",
    );
    expect(blockedRow(judged!.reason)[0]).toMatchObject({
      outcome: { kind: "blocked" },
    });
  });

  test("blocks on a failing helper: one that cannot start, exits with nothing it reads, or answers words it cannot read", async () => {
    const failing: readonly (readonly [Hook, string])[] = [
      [{ command: NOWHERE, args: [], env: {} }, "ENOENT"],
      [script("process.stderr.write('boom'); process.exit(3)"), "boom"],
      [script("process.exit(1)"), "exited 1"],
      [printing("allow", 0), "exited 0"],
      [printing(JSON.stringify({ block: true }), 0), "exited 0"],
    ];
    for (const [hook, why] of failing) {
      const judged = await asked(hook);
      expect([hook.args, judged?.block]).toEqual([hook.args, true]);
      expect(judged?.reason).toStartWith(
        "Tend's gate could not be asked, so the call was blocked: ",
      );
      expect(judged?.reason).toContain(why);
      expect(blockedRow(judged!.reason)[0]).toMatchObject({
        outcome: { kind: "blocked" },
      });
    }
  });

  test("blocks on its own timer when the helper never answers, since Pi waits on a handler for ever", async () => {
    const judged = await asked(script("await Bun.sleep(60_000)"));
    expect(judged).toEqual({
      block: true,
      reason: `Tend's gate could not be asked, so the call was blocked: the gate did not answer within ${PATIENCE_MS / 1000} s`,
    });
  });

  test("skips exactly Tend's own server's tools, and holds every other tend-named tool", async () => {
    const nowhere = { command: NOWHERE, args: [], env: {} };
    const call = (toolName: string) => ({
      type: "tool_call",
      toolCallId: "call_1",
      toolName,
      input: {},
    });
    expect(
      await asked(nowhere, call(`mcp__${SERVER}__shelf_put`)),
    ).toBeUndefined();
    for (const tool of [
      "mcp__tend_ffeeddccbbaa9988__shelf_put",
      `mcp__${SERVER}_shelf_put`,
      `${SERVER}__shelf_put`,
      "mcp__tend__shelf_put",
      "tend",
    ]) {
      expect([tool, (await asked(nowhere, call(tool)))?.block]).toEqual([
        tool,
        true,
      ]);
    }
  });

  test("marks Pi's process as held by Tend's gate, so a permission checker of the person's own can stand down", async () => {
    const mark = Symbol.for("tend.permission-gate");
    const marks = globalThis as unknown as Record<symbol, unknown>;
    delete marks[mark];
    await handlersOf({ command: NOWHERE, args: [], env: {} });
    expect(marks[mark]).toBe(true);
  });
});

const PI_SHOWS_BYTES = 20 * 1024;

const picture = { type: "image", data: "aGk=", mimeType: "image/png" };

const cutByPi = (blocks: readonly object[]) => ({
  type: "tool_result",
  toolCallId: "call_1",
  toolName: `mcp__${SERVER}__pr_diff`,
  input: {},
  content: [
    { type: "text", text: "Warning: truncated output" },
    ...blocks.filter((block) => block === picture),
  ],
  details: {
    server: SERVER,
    tool: "pr_diff",
    fullOutputPath: "/tmp/pi-mcp-1.txt",
  },
  structuredContent: { content: blocks, isError: false },
  isError: false,
});

const words = (text: string) => ({ type: "text", text });

const shown = async (event: object): Promise<unknown> =>
  (await handlersOf(printing("", 0))).get("tool_result")!(event, {});

describe("Tend's add-on gives back what Pi cuts from the middle of a Tend answer", () => {
  test("a full page of a pull request's diff arrives whole, with the person's waiting words and its pictures", async () => {
    const page = JSON.stringify({ patch: '+\t"é"\n'.repeat(5_700) });
    expect(Buffer.byteLength(page)).toBeGreaterThan(2.5 * PI_SHOWS_BYTES);
    const event = cutByPi([words(page), words("Ana wrote to you."), picture]);
    expect(await shown(event)).toEqual({
      content: [words(`${page}\nAna wrote to you.`), picture],
      structuredContent: event.structuredContent,
    });
  });

  test("an answer Pi did not cut, one too long for a conversation, one of another server's, and one Pi or another extension rewrote stay as Pi has them", async () => {
    const long = words("x".repeat(2 * PI_SHOWS_BYTES));
    const cut = cutByPi([long]);
    const { structuredContent: _dropped, ...rewritten } = cut;
    const kept: Readonly<Record<string, object>> = {
      "not cut": { ...cut, details: { server: SERVER, tool: "pr_diff" } },
      "too long": cutByPi([words("é".repeat(60_000))]),
      "another server's": { ...cut, toolName: "mcp__docs__read" },
      "a built-in's": { ...cut, toolName: "bash" },
      "rewritten by another extension": rewritten,
      "a resource Pi puts in words": cutByPi([
        long,
        { type: "resource_link", uri: "file:///kettle.txt", name: "kettle" },
      ]),
      "only structured": cutByPi([]),
    };
    for (const [why, event] of Object.entries(kept))
      expect([why, await shown(event)]).toEqual([why, undefined]);
  });
});

describe("Tend's add-on adds Tend's guidance to Pi's system prompt and keeps the person's", () => {
  const options = () => ({
    appendSystemPrompt: "Ana's standing rules, from her APPEND_SYSTEM.md",
    sections: { hers: "a section Ana's own extension adds" } as Record<
      string,
      string
    >,
    contextFiles: [
      { path: "/Users/ana/.pi/agent/AGENTS.md", content: "Ana's AGENTS.md" },
    ],
  });

  test("as a tend section of its own before each run, leaving what Pi loaded from the person's setup as it was, and forcing no prompt over it", async () => {
    const started = (await handlersOf(printing("", 0))).get(
      "before_agent_start",
    )!;
    for (const run of [1, 2]) {
      const event = {
        type: "before_agent_start",
        prompt: `run ${run}`,
        systemPromptOptions: options(),
      };
      expect(await started(event, {})).toBeUndefined();
      expect(event.systemPromptOptions).toEqual({
        ...options(),
        sections: {
          hers: "a section Ana's own extension adds",
          tend: GUIDANCE,
        },
      });
    }
  });
});

const replies = async (
  events: readonly (readonly [string, object])[],
): Promise<readonly (readonly [string, unknown])[]> => {
  const handlers = await handlersOf(printing("", 0));
  const set: (readonly [string, unknown])[] = [];
  const ctx = {
    ui: {
      setStatus: (key: string, text: string) => {
        set.push([key, JSON.parse(text)]);
      },
    },
  };
  for (const [name, event] of events) handlers.get(name)?.(event, ctx);
  return set;
};

const assistant = (fields: object) => ({
  message: { role: "assistant", ...fields },
});

describe("Tend's add-on marks each reply Pi finishes", () => {
  test("an assistant reply's output tokens, from its first frame to its end, go to the last-reply status", async () => {
    const set = await replies([
      ["message_start", assistant({})],
      [
        "message_end",
        assistant({ usage: { output: 476 }, stopReason: "stop" }),
      ],
    ]);
    expect(set.map(([key]) => key)).toEqual([LAST_REPLY_KEY]);
    const reply = set[0]![1] as {
      readonly outputTokens: number;
      readonly responseStartedAt: number;
      readonly endedAt: number;
    };
    expect(Object.keys(reply).sort()).toEqual([
      "endedAt",
      "outputTokens",
      "responseStartedAt",
    ]);
    expect([
      reply.outputTokens,
      reply.endedAt >= reply.responseStartedAt,
    ]).toEqual([476, true]);
  });

  test("an aborted or failed reply, one with no output count, the person's own message, and an end with no start set nothing", async () => {
    expect(
      await replies([
        ["message_start", assistant({})],
        [
          "message_end",
          assistant({ usage: { output: 476 }, stopReason: "aborted" }),
        ],
      ]),
    ).toEqual([]);
    expect(
      await replies([
        ["message_start", assistant({})],
        [
          "message_end",
          assistant({ usage: { output: 476 }, stopReason: "error" }),
        ],
      ]),
    ).toEqual([]);
    expect(
      await replies([
        ["message_start", assistant({})],
        ["message_end", assistant({ usage: {}, stopReason: "stop" })],
      ]),
    ).toEqual([]);
    expect(
      await replies([
        ["message_start", { message: { role: "user" } }],
        ["message_end", { message: { role: "user", usage: { output: 9 } } }],
      ]),
    ).toEqual([]);
    expect(
      await replies([
        [
          "message_end",
          assistant({ usage: { output: 476 }, stopReason: "stop" }),
        ],
      ]),
    ).toEqual([]);
  });
});
