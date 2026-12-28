#!/usr/bin/env bun
import { isFields, type Fields } from "../fields";
import { lines } from "../lines";
import {
  ASKS,
  COMMAND,
  refuserFor,
  runLine,
  SKILL_ASKED,
  skillFile,
  skillSaid,
  UNOFFERED,
} from "../stand-in-kit";

const VALUED = new Set([
  "--mode",
  "--extension",
  "--skill",
  "--model",
  "--thinking",
  "--fork",
  "--session-id",
]);
const REQUIRED = ["--mode", "--extension", "--session-id"];
const NO_BUILT_IN = "--no-builtin-tools";
const NO_EXTENSIONS = "--no-extensions";
const SWITCHES = new Set([NO_BUILT_IN, NO_EXTENSIONS]);
const MCP_EXTENSION = "builtin:mcp";
const LISTING = "--no-session";
const LISTING_ARGS = [
  "--mode",
  "rpc",
  LISTING,
  "--no-context-files",
  "--no-skills",
];
const MODELS = [
  {
    provider: "stand-in",
    id: "plain",
    name: "Stand-in Plain",
    reasoning: false,
  },
  {
    provider: "stand-in",
    id: "thinker",
    name: "Stand-in Thinker",
    reasoning: true,
    thinkingLevelMap: { low: "low", high: "high" },
  },
  {
    provider: "stand-in",
    id: "deep",
    name: "Stand-in Deep",
    reasoning: true,
    thinkingLevelMap: { xhigh: "xhigh", max: null },
  },
];
const WIDGET = /\bprint a widget\b/i;
const COMMANDS = [
  {
    name: "reload",
    description: "Reload extensions, skills and prompts",
    source: "extension",
  },
  { name: "review", description: "Review the changes", source: "prompt" },
  {
    name: "skill:tidy",
    description: "Pi's own way to tidy",
    source: "skill",
    location: "user",
    sourceInfo: { path: "/home/stand-in/.pi/agent/skills/tidy/SKILL.md" },
  },
];
const PLAN_WIDGET = {
  widgetKey: "plan",
  widgetPlacement: "aboveEditor",
  widgetLines: [
    "\x1b[1mPlan (2 steps)\x1b[0m",
    "✓ done read what was asked",
    "○ next do it",
  ],
};
const FREEFORM = "\u270f\ufe0f Type custom response...";
const PROCESSING =
  "Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message.";

const refuse = refuserFor("pi");

const listing = (args: readonly string[]): boolean => {
  if (!args.includes(LISTING)) return false;
  if (args.join(" ") !== LISTING_ARGS.join(" "))
    refuse(`a run with ${LISTING} takes exactly ${LISTING_ARGS.join(" ")}`);
  return true;
};

const answerModels = async (): Promise<void> => {
  for await (const line of lines(Bun.stdin.stream())) {
    const frame: unknown = line.trim() === "" ? {} : JSON.parse(line);
    const command = isFields(frame) ? frame : {};
    if (command.type === "get_state")
      say({
        id: command.id,
        type: "response",
        command: "get_state",
        success: true,
        data: { model: MODELS[1], thinkingLevel: "medium" },
      });
    if (command.type === "get_available_models")
      say({
        id: command.id,
        type: "response",
        command: "get_available_models",
        success: true,
        data: { models: MODELS },
      });
  }
};

const handed: string[] = [];
const extensions: string[] = [];

const flagsOf = (args: readonly string[]): Map<string, string> => {
  const seen = new Map<string, string>();
  for (
    let at = 0;
    at < args.length;
    at += SWITCHES.has(args[at] ?? "") ? 1 : 2
  ) {
    const flag = args[at] ?? "";
    const value = SWITCHES.has(flag) ? "" : args[at + 1];
    if ((!SWITCHES.has(flag) && !VALUED.has(flag)) || value === undefined)
      refuse(`Pi takes no ${JSON.stringify(flag)} here`);
    if (flag === "--skill") handed.push(value!);
    if (flag === "--extension") extensions.push(value!);
    seen.set(flag, value!);
  }
  const files = extensions.filter((one) => !one.startsWith("builtin:"));
  if (files.length !== 1)
    refuse(
      `Pi here takes one extension file, Tend's add-on, not ${JSON.stringify(files)}`,
    );
  if (
    extensions.some(
      (one) => one.startsWith("builtin:") && one !== MCP_EXTENSION,
    )
  )
    refuse(`the only built-in extension Pi here loads is ${MCP_EXTENSION}`);
  if (seen.has(NO_EXTENSIONS) && !extensions.includes(MCP_EXTENSION))
    refuse(
      `with ${NO_EXTENSIONS}, the servers an extension registers connect only when ${MCP_EXTENSION} is named`,
    );
  seen.set("--extension", files[0]!);
  for (const flag of REQUIRED)
    if (!seen.has(flag)) refuse(`${flag} is missing`);
  if (seen.get("--mode") !== "rpc") refuse("the mode is rpc");
  return seen;
};

const say = (frame: Fields): void => {
  process.stdout.write(`${JSON.stringify(frame)}\n`);
};

let statuses = 0;

const STATUS_UI: Fields = {
  ui: {
    setStatus: (statusKey: string, statusText: string) => {
      statuses += 1;
      say({
        type: "extension_ui_request",
        id: `status-${statuses}`,
        method: "setStatus",
        statusKey,
        statusText,
      });
    },
  },
};

const STATS = {
  tokens: {
    input: 900,
    output: 40,
    cacheRead: 100,
    cacheWrite: 0,
    total: 1040,
  },
  cost: 0.02,
  contextUsage: { tokens: 1040, contextWindow: 200000, percent: 0.52 },
};

type Judged = { readonly block: true; readonly reason: string } | undefined;

type ToolCall = (event: Fields, ctx: Fields) => Promise<Judged>;

type Listener = (event: Fields, ctx: Fields) => void;

const LISTENED = [
  "tool_result",
  "message_start",
  "message_end",
  "before_agent_start",
];

const listeners = new Map<string, Listener>();

const guidanceFor = (prompt: string): string => {
  const systemPromptOptions = {
    appendSystemPrompt: "",
    sections: {} as Record<string, string>,
  };
  listeners.get("before_agent_start")?.(
    { type: "before_agent_start", prompt, systemPromptOptions },
    {},
  );
  return systemPromptOptions.sections.tend ?? "";
};

const loaded = async (path: string): Promise<ToolCall> => {
  const registered: string[] = [];
  const handlers: ToolCall[] = [];
  const api = new Proxy(
    {},
    {
      get: (_, name) => {
        if (name === "registerMcpServer") {
          return (server: string, config: Fields) => {
            if (
              typeof config.command !== "string" ||
              !Array.isArray(config.args)
            )
              refuse("Tend's add-on registered a server that is not stdio");
            registered.push(server);
          };
        }
        if (name === "on") {
          return (event: string, handler: ToolCall) => {
            if (LISTENED.includes(event)) {
              listeners.set(event, handler as unknown as Listener);
              return;
            }
            if (event !== "tool_call")
              refuse(`Tend's add-on listened for ${event}`);
            handlers.push(handler);
          };
        }
        return refuse(`Tend's add-on reached for pi.${String(name)}`);
      },
    },
  );
  const add = (await import(path)) as {
    readonly default: (pi: unknown) => void;
  };
  add.default(api);
  if (registered.length !== 1)
    refuse(`Tend's add-on registered ${registered.length} servers, not one`);
  if (!listeners.has("before_agent_start"))
    refuse("Tend's add-on adds no guidance before a run");
  const [handler, ...more] = handlers;
  if (handler === undefined || more.length > 0)
    refuse(
      `Tend's add-on held tool calls with ${handlers.length} handlers, not one`,
    );
  return handler!;
};

const main = async (): Promise<void> => {
  if (listing(process.argv.slice(2))) {
    await answerModels();
    return;
  }
  const flags = flagsOf(process.argv.slice(2));
  const held = await loaded(flags.get("--extension")!);
  let calls = 0;
  let messages = 0;
  let halted = false;
  const shell: { running: { kill(): void } | null } = { running: null };
  const ran = async (
    line: string,
  ): Promise<{ readonly said: string; readonly failed: boolean }> => {
    if (halted) return { said: "Command aborted", failed: true };
    const child = runLine(line);
    shell.running = child;
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    shell.running = null;
    if (code === 0)
      return { said: out === "" ? "(no output)" : out, failed: false };
    return {
      said: `${out}${err}\n\nCommand exited with code ${code}`,
      failed: true,
    };
  };
  let stamps = 1_793_355_000_000;
  const written = (
    responseId: string,
    kind: "text" | "thinking",
    text: string,
    stopReason: string,
  ): void => {
    stamps += 1;
    const timestamp = stamps;
    const block =
      kind === "text"
        ? { type: "text", text }
        : { type: "thinking", thinking: text };
    const started = {
      role: "assistant",
      content: [],
      stopReason: "pending",
      timestamp,
    };
    say({ type: "message_start", message: started });
    listeners.get("message_start")?.({ message: started }, STATUS_UI);
    say({
      type: "message_update",
      assistantMessageEvent: { type: `${kind}_start`, contentIndex: 0 },
    });
    for (const delta of text.match(/\S+\s*|\s+/g) ?? [])
      say({
        type: "message_update",
        assistantMessageEvent: {
          type: `${kind}_delta`,
          contentIndex: 0,
          delta,
        },
      });
    say({
      type: "message_update",
      assistantMessageEvent: { type: `${kind}_end`, contentIndex: 0 },
    });
    const ended = {
      role: "assistant",
      content: [block],
      responseId,
      usage: { input: 0, output: 0 },
      stopReason: halted ? "aborted" : stopReason,
      timestamp,
    };
    say({ type: "message_end", message: ended });
    listeners.get("message_end")?.({ message: ended }, STATUS_UI);
  };
  const dialogs = new Map<string, (answer: Fields) => void>();
  let dialogsOpened = 0;
  let aborted = null as (() => void) | null;
  const dialog = (request: Fields): Promise<Fields> => {
    dialogsOpened += 1;
    const id = `ui-${dialogsOpened}`;
    const answered = new Promise<Fields>((resolve) => {
      dialogs.set(id, (answer) => {
        dialogs.delete(id);
        aborted = null;
        resolve(answer);
      });
      aborted = () => dialogs.get(id)?.({ cancelled: true });
    });
    say({ type: "extension_ui_request", id, ...request });
    return answered;
  };
  const asking = async (): Promise<void> => {
    calls += 1;
    const call = `call_stand_in_${calls}`;
    say({
      type: "tool_execution_start",
      toolCallId: call,
      toolName: "ask_user",
      args: { question: "Go on?" },
    });
    const picked = await dialog({
      method: "select",
      title: "Go on?",
      options: ["Yes", "No", FREEFORM],
      default: "Yes",
    });
    const words =
      picked.value === FREEFORM
        ? await dialog({
            method: "input",
            title: "Your answer",
            placeholder: "Type it here",
          })
        : picked;
    const said =
      words.cancelled === true
        ? "The person dismissed the question."
        : `The person answered: ${String(words.value)}`;
    say({
      type: "tool_execution_end",
      toolCallId: call,
      toolName: "ask_user",
      result: { content: [{ type: "text", text: said }] },
      isError: false,
    });
    messages += 1;
    written(`stand-in-${messages}`, "text", said, "stop");
  };
  const working = async (message: string): Promise<void> => {
    if (ASKS.test(message)) return asking();
    calls += 1;
    messages += 1;
    const call = `call_stand_in_${calls}`;
    const input = { command: COMMAND.exec(message)?.[1] ?? "true" };
    const skill = SKILL_ASKED.exec(message.trim())?.[1] ?? null;
    if (skill !== null) {
      const folder = flags.has(NO_BUILT_IN)
        ? null
        : (handed.find((one) => one.split("/").at(-1) === skill) ?? null);
      written(
        `stand-in-${messages}`,
        "text",
        skillSaid(skill, guidanceFor(message), skillFile(folder)),
        "stop",
      );
      return;
    }
    if (flags.has(NO_BUILT_IN) && !UNOFFERED.test(message)) {
      written(
        `stand-in-${messages}`,
        "text",
        `I hold no tool that runs commands, so I did not run \`${input.command}\`.`,
        "stop",
      );
      return;
    }
    if (WIDGET.test(message))
      say({
        type: "extension_ui_request",
        id: `widget-${messages}`,
        method: "setWidget",
        ...PLAN_WIDGET,
      });
    written(
      `thinking-${messages}`,
      "thinking",
      `Reading what was asked: ${message.trim().split("\n")[0]!.slice(0, 60)}`,
      "toolUse",
    );
    say({
      type: "tool_execution_start",
      toolCallId: call,
      toolName: "bash",
      args: input,
    });
    const judged = await held(
      { type: "tool_call", toolCallId: call, toolName: "bash", input },
      { cwd: process.cwd() },
    );
    const result =
      judged === undefined
        ? await ran(input.command)
        : { said: judged.reason, failed: true };
    const first = result.said.split("\n")[0]!;
    if (judged === undefined && first !== result.said)
      say({
        type: "tool_execution_update",
        toolCallId: call,
        toolName: "bash",
        args: input,
        partialResult: { content: [{ type: "text", text: first }] },
      });
    say({
      type: "tool_execution_end",
      toolCallId: call,
      toolName: "bash",
      result: { content: [{ type: "text", text: result.said }] },
      isError: result.failed,
    });
    written(`stand-in-${messages}`, "text", "done", "stop");
  };
  const queued: string[] = [];
  let active = false;
  const taken = (message: string): Promise<void> => {
    stamps += 1;
    const user = {
      role: "user",
      content: [{ type: "text", text: message }],
      timestamp: stamps,
    };
    say({ type: "message_start", message: user });
    say({ type: "message_end", message: user });
    return working(message);
  };
  const turn = async (id: unknown, message: string): Promise<void> => {
    say({
      id,
      type: "response",
      command: "prompt",
      success: true,
      data: { disposition: "started" },
    });
    say({ type: "agent_start" });
    halted = false;
    await taken(message);
    while (!halted && queued.length > 0) await taken(queued.shift()!);
    queued.splice(0);
    say({ type: "agent_end", messages: [] });
    active = false;
    say({ type: "agent_settled", aborted: halted });
  };
  const prompted = (command: Fields): void => {
    const message = typeof command.message === "string" ? command.message : "";
    if (!active) {
      active = true;
      turns = turns.then(() => turn(command.id, message));
      return;
    }
    if (typeof command.streamingBehavior !== "string") {
      say({
        id: command.id,
        type: "response",
        command: "prompt",
        success: false,
        error: PROCESSING,
      });
      return;
    }
    queued.push(message);
    say({
      id: command.id,
      type: "response",
      command: "prompt",
      success: true,
      data: { disposition: "queued" },
    });
  };
  const compacted = (id: unknown): void => {
    say({ type: "compaction_start", reason: "manual" });
    const result = {
      summary: "The person asked the stand-in to do things.",
      firstKeptEntryId: "stand-in-kept",
      tokensBefore: 1200,
    };
    say({
      type: "compaction_end",
      reason: "manual",
      result,
      aborted: false,
      willRetry: false,
    });
    say({
      id,
      type: "response",
      command: "compact",
      success: true,
      data: result,
    });
  };
  let turns: Promise<void> = Promise.resolve();
  for await (const line of lines(Bun.stdin.stream())) {
    const frame: unknown = line.trim() === "" ? {} : JSON.parse(line);
    const command = isFields(frame) ? frame : {};
    if (command.type === "prompt") prompted(command);
    if (
      command.type === "extension_ui_response" &&
      typeof command.id === "string"
    )
      dialogs.get(command.id)?.(command);
    if (command.type === "steer" || command.type === "follow_up") {
      queued.push(typeof command.message === "string" ? command.message : "");
      say({
        id: command.id,
        type: "response",
        command: command.type,
        success: true,
        data: { disposition: "queued" },
      });
    }
    if (command.type === "abort") {
      say({
        id: command.id,
        type: "response",
        command: command.type,
        success: true,
      });
      halted = active;
      shell.running?.kill();
      aborted?.();
    }
    if (command.type === "get_session_stats")
      say({
        id: command.id,
        type: "response",
        command: "get_session_stats",
        success: true,
        data: STATS,
      });
    if (command.type === "get_commands")
      say({
        id: command.id,
        type: "response",
        command: "get_commands",
        success: true,
        data: {
          commands: [
            ...COMMANDS,
            ...handed.map((folder) => ({
              name: `skill:${folder.split("/").at(-1)}`,
              description: null,
              source: "skill",
              location: "path",
              sourceInfo: { path: `${folder}/SKILL.md` },
            })),
          ],
        },
      });
    if (command.type === "compact")
      turns = turns.then(() => compacted(command.id));
  }
  await turns;
};

await main();
