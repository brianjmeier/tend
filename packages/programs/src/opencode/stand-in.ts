#!/usr/bin/env bun
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

import { fieldsOf, type Fields } from "../fields";
import {
  answer,
  connect,
  fault,
  lingered,
  promptWords,
  say,
  wire,
  type Turn,
} from "../acp/stand-in";
import { lines } from "../lines";
import {
  ASKS,
  COMMAND,
  paused,
  refuserFor,
  runLine,
  SHELF,
  type Server,
} from "../stand-in-kit";

const COMMANDS = [
  { name: "init", description: "guided AGENTS.md setup" },
  {
    name: "review",
    description: "review changes [commit|branch|pr], defaults to uncommitted",
  },
];
const GATED = {
  edit: "ask",
  bash: "ask",
  webfetch: "ask",
  external_directory: "ask",
};
const KEPT = `${tmpdir()}/tend-opencode-stand-in`;
const MODELS = ["stand-in/large", "stand-in/small", "other/echo"];
const OPTIONS = [
  { optionId: "once", kind: "allow_once", name: "Allow once" },
  { optionId: "always", kind: "allow_always", name: "Always allow" },
  { optionId: "reject", kind: "reject_once", name: "Reject" },
];
const ABORTED = "Tool execution aborted";

const refuse = refuserFor("opencode");

type Dialect = {
  readonly versionLine: string;
  readonly agentVersion: string;
  readonly modelsArgs: string;
  readonly shellTitle: string;
  readonly rejectedText: string;
  completedShell(
    toolCallId: string,
    line: string,
    whole: string,
    code: number,
  ): Fields;
  shelved(
    server: Server,
    thing: string,
    mint: (prefix: string) => string,
    update: (change: Fields) => void,
  ): Promise<string>;
  compacted(
    update: (change: Fields) => void,
    spoken: (
      kind: "agent_message_chunk" | "agent_thought_chunk",
      words: string,
    ) => Promise<void>,
  ): Promise<void>;
};

const V1: Dialect = {
  versionLine: "1.18.31",
  agentVersion: "1.18.31",
  modelsArgs: "--pure models",
  shellTitle: "bash",
  rejectedText: "The user rejected permission to use this specific tool call.",
  completedShell: (toolCallId, line, whole, code) => ({
    sessionUpdate: "tool_call_update",
    toolCallId,
    status: "completed",
    title: line,
    content: [{ type: "content", content: { type: "text", text: whole } }],
    rawOutput: {
      output: whole,
      metadata: { output: whole, exit: code, truncated: false },
    },
  }),
  shelved: async (server, thing, mint, update) => {
    const toolCallId = mint("call_");
    const title = `${server.name}_shelf_put`;
    update({
      sessionUpdate: "tool_call",
      toolCallId,
      title,
      kind: "other",
      status: "pending",
      locations: [],
      rawInput: {},
    });
    update({
      sessionUpdate: "tool_call_update",
      toolCallId,
      status: "in_progress",
      kind: "other",
      title,
      rawInput: { item: thing },
    });
    const answer = await server.call("tools/call", {
      name: "shelf_put",
      arguments: { item: thing },
    });
    const failed =
      answer.error !== undefined || fieldsOf(answer.result).isError === true;
    const text = JSON.stringify(answer.result ?? answer.error ?? null);
    update({
      sessionUpdate: "tool_call_update",
      toolCallId,
      status: failed ? "failed" : "completed",
      title,
      content: [{ type: "content", content: { type: "text", text } }],
      rawOutput: failed ? { error: text } : { output: text },
    });
    return failed
      ? `I could not put ${thing} on the shelf.`
      : `I put ${thing} on the shelf.`;
  },
  compacted: async (_update, spoken) => {
    await spoken(
      "agent_message_chunk",
      "Summary: the person asked the stand-in to do things.",
    );
  },
};

const V2: Dialect = {
  versionLine: "opencode v2.4.2",
  agentVersion: "2.4.2",
  modelsArgs: "models --standalone",
  shellTitle: "shell",
  rejectedText: "The user declined this tool call",
  completedShell: (toolCallId, _line, whole, code) => ({
    sessionUpdate: "tool_call_update",
    toolCallId,
    status: "completed",
    content: [{ type: "content", content: { type: "text", text: whole } }],
    rawOutput: {
      output: whole,
      metadata: { output: whole, exit: code, truncated: false },
    },
  }),
  shelved: async (server, thing, mint, update) => {
    const toolCallId = mint("call_");
    const input = { item: thing };
    const code = `return await tools.${server.name}.shelf_put(${JSON.stringify(input)});`;
    update({
      sessionUpdate: "tool_call",
      toolCallId,
      title: "execute",
      kind: "other",
      status: "pending",
      locations: [],
      rawInput: {},
    });
    update({
      sessionUpdate: "tool_call_update",
      toolCallId,
      status: "in_progress",
      kind: "other",
      title: "execute",
      rawInput: { code },
    });
    const answer = await server.call("tools/call", {
      name: "shelf_put",
      arguments: input,
    });
    const failed =
      answer.error !== undefined || fieldsOf(answer.result).isError === true;
    const text = JSON.stringify(answer.result ?? answer.error ?? null);
    const toolCalls = [
      {
        tool: `${server.name}.shelf_put`,
        status: failed ? "error" : "completed",
        input,
      },
    ];
    update({
      sessionUpdate: "tool_call_update",
      toolCallId,
      status: failed ? "failed" : "completed",
      content: [{ type: "content", content: { type: "text", text } }],
      rawOutput: failed
        ? { error: text, metadata: { toolCalls } }
        : { output: text, metadata: { toolCalls } },
    });
    return failed
      ? `I could not put ${thing} on the shelf.`
      : `I put ${thing} on the shelf.`;
  },
  compacted: async (update) => {
    const summary = "Summary: the person asked the stand-in to do things.";
    update({ sessionUpdate: "compaction_update", status: "in_progress" });
    for (const word of summary.split(/(?<= )/)) {
      update({
        sessionUpdate: "compaction_summary_chunk",
        content: { type: "text", text: word },
      });
      await paused();
    }
    update({
      sessionUpdate: "compaction_update",
      status: "completed",
      summary: [{ type: "text", text: summary }],
    });
  },
};

const DIALECTS: Readonly<Record<string, Dialect>> = { "1": V1, "2": V2 };

const dialectOf = (): Dialect =>
  DIALECTS[process.env.OPENCODE_STAND_IN_VERSION ?? "1"] ?? V1;

const skillPathsOf = (skills: unknown): readonly string[] => {
  if (Array.isArray(skills)) return skills.map(String);
  const paths = fieldsOf(skills).paths;
  return Array.isArray(paths) ? paths.map(String) : [];
};

const configOf = (): Fields => {
  const raw =
    process.env.OPENCODE_CONFIG_CONTENT ??
    refuse("OPENCODE_CONFIG_CONTENT is not set");
  const config = fieldsOf(JSON.parse(raw));
  if (Object.hasOwn(config, "permissions"))
    refuse("top-level permissions override is not stripped");
  for (const [key, wanted] of Object.entries(GATED))
    if (fieldsOf(config.permission)[key] !== wanted)
      refuse(`permission.${key} is ${JSON.stringify(wanted)}`);
  const instructions = Array.isArray(config.instructions)
    ? config.instructions.map(String)
    : refuse("instructions is a list");
  if (
    !instructions.some(
      (path) => path.endsWith("/tend-opencode.md") && existsSync(path),
    )
  )
    refuse("Tend's guidance is not among the instructions");
  for (const path of skillPathsOf(config.skills))
    if (!existsSync(path)) refuse(`the skills path ${path} is not a folder`);
  for (const kept of ["agent", "agents", "mode"]) {
    for (const entry of Object.values(fieldsOf(config[kept]))) {
      const fields = fieldsOf(entry);
      if (
        Object.hasOwn(fields, "permission") ||
        Object.hasOwn(fields, "permissions")
      )
        refuse(`an ${kept} keeps its own permissions`);
    }
  }
  return config;
};

const keptPath = (named: string): string => `${KEPT}/${named}`;

const main = async (): Promise<void> => {
  const dialect = dialectOf();
  const argv = process.argv.slice(2);
  const joined = argv.join(" ");
  if (joined === "--version") {
    process.stdout.write(`${dialect.versionLine}\n`);
    return;
  }
  if (joined === dialect.modelsArgs) {
    process.stdout.write(`${MODELS.join("\n")}\n`);
    return;
  }
  if (joined !== "acp")
    refuse(
      `OpenCode is run as \`acp\`, \`--version\`, or \`${dialect.modelsArgs}\` here, not ${JSON.stringify(argv)}`,
    );
  configOf();
  let initialized = false;
  let conversation: string | null = null;
  let server: Server | null = null;
  let running: Turn | null = null;
  const shell: { running: { kill(): void } | null } = { running: null };

  const { mint, ask, settle, update, spoken } = wire(
    { askId: (count) => count, messagePrefix: "msg_" },
    () => conversation,
  );

  const ran = async (now: Turn, line: string): Promise<string> => {
    const toolCallId = mint("call_");
    const rawInput = {
      command: line,
      description: "Run what was asked",
      cwd: process.cwd(),
    };
    update({
      sessionUpdate: "tool_call",
      toolCallId,
      title: dialect.shellTitle,
      kind: "execute",
      status: "pending",
      locations: [{ path: process.cwd() }],
      rawInput: { cwd: process.cwd() },
    });
    update({
      sessionUpdate: "tool_call_update",
      toolCallId,
      status: "in_progress",
      kind: "execute",
      title: line,
      rawInput,
    });
    const answer = fieldsOf(
      fieldsOf(
        await ask("session/request_permission", {
          sessionId: conversation,
          toolCall: {
            toolCallId,
            title: line,
            kind: "execute",
            status: "pending",
            locations: [],
            rawInput: { command: line },
          },
          options: OPTIONS,
        }),
      ).result,
    ).outcome;
    if (fieldsOf(answer).outcome === "cancelled" || now.cancelled) {
      update({
        sessionUpdate: "tool_call_update",
        toolCallId,
        status: "failed",
        kind: "execute",
        title: line,
        content: [
          { type: "content", content: { type: "text", text: ABORTED } },
        ],
        rawOutput: { error: ABORTED, metadata: { interrupted: true } },
      });
      return `I stopped before \`${line}\`.`;
    }
    if (fieldsOf(answer).optionId !== "once") {
      update({
        sessionUpdate: "tool_call_update",
        toolCallId,
        status: "failed",
        kind: "execute",
        title: line,
        rawInput,
        content: [
          {
            type: "content",
            content: { type: "text", text: dialect.rejectedText },
          },
        ],
        rawOutput: { error: dialect.rejectedText },
      });
      return `I could not run \`${line}\`: Tend's gate declined it.`;
    }
    const child = runLine(line);
    shell.running = child;
    let output = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) {
      const text = decoder.decode(chunk, { stream: true });
      output += text;
      if (text !== "")
        update({
          sessionUpdate: "tool_call_update",
          toolCallId,
          status: "in_progress",
          kind: "execute",
          title: line,
          content: [
            { type: "content", content: { type: "text", text: output } },
          ],
        });
      await paused();
    }
    const [err, code] = await Promise.all([
      new Response(child.stderr).text(),
      child.exited,
    ]);
    shell.running = null;
    const whole = `${output}${err}`;
    update(dialect.completedShell(toolCallId, line, whole, code));
    return code === 0
      ? `I ran \`${line}\`.`
      : `I ran \`${line}\`, and it failed.`;
  };

  const shelved = async (thing: string): Promise<string> => {
    if (server === null || !server.tools.includes("shelf_put"))
      return `I have no shelf_put tool, so ${thing} is not on the shelf.`;
    return dialect.shelved(server, thing, mint, update);
  };

  const compacted = async (now: Turn): Promise<void> => {
    await dialect.compacted(update, spoken);
    running = null;
    say({
      id: now.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 120, outputTokens: 12, totalTokens: 132 },
        _meta: {},
      },
    });
  };

  const turn = async (now: Turn, words: string): Promise<void> => {
    if (words.trim() === "/compact") return compacted(now);
    const line = COMMAND.exec(words)?.[1] ?? null;
    const thing = SHELF.exec(words)?.[1] ?? null;
    await spoken(
      "agent_thought_chunk",
      `Reading what was asked: ${words.trim().split("\n")[0]!.slice(0, 60)}`,
    );
    let reply = "done";
    if (ASKS.test(words) && !now.cancelled) {
      const heard = await ask("_opencode/question", {
        sessionId: conversation,
        question: "Go on?",
      });
      reply =
        heard.error === undefined
          ? "The person answered."
          : `The person did not answer: ${String(fieldsOf(heard.error).message)}`;
    }
    if (line !== null && !now.cancelled) reply = await ran(now, line);
    if (thing !== null && !now.cancelled) reply = await shelved(thing);
    if (!now.cancelled) await spoken("agent_message_chunk", reply);
    if (!now.cancelled) await lingered(now);
    update({
      sessionUpdate: "usage_update",
      used: 120,
      size: 128000,
      cost: { amount: 0, currency: "USD" },
    });
    running = null;
    say({
      id: now.id,
      result: now.cancelled
        ? {
            stopReason: "cancelled",
            usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
            _meta: {},
          }
        : {
            stopReason: "end_turn",
            usage: { inputTokens: 120, outputTokens: 12, totalTokens: 132 },
            _meta: {},
          },
    });
  };

  const opened = async (
    id: unknown,
    method: string,
    params: Fields,
  ): Promise<void> => {
    if (
      typeof params.cwd !== "string" ||
      !existsSync(params.cwd) ||
      realpathSync(params.cwd) !== realpathSync(process.cwd())
    )
      return fault(
        id,
        `the conversation's folder is ${process.cwd()}, not ${JSON.stringify(params.cwd)}`,
      );
    const servers = Array.isArray(params.mcpServers)
      ? params.mcpServers.map(fieldsOf)
      : [];
    if (
      servers.length !== 1 ||
      !/^tend_[0-9a-f]{16}$/.test(String(servers[0]!.name))
    )
      return fault(
        id,
        "one MCP server named tend_<hex> rides the conversation",
      );
    if (method === "session/load") {
      const named = String(params.sessionId ?? "");
      if (!/^ses_[0-9a-f]{32}$/.test(named) || !existsSync(keptPath(named)))
        return fault(id, "Internal error: OpenCode service failure");
      conversation = named;
    } else {
      conversation = `ses_${crypto.randomUUID().replaceAll("-", "")}`;
    }
    server = await connect(servers[0]!, "stand-in-opencode");
    answer(
      id,
      method === "session/new"
        ? { sessionId: conversation, configOptions: [] }
        : { configOptions: [] },
    );
    update({
      sessionUpdate: "available_commands_update",
      availableCommands: COMMANDS,
    });
  };

  const handle = async (frame: Fields): Promise<void> => {
    const { id, method } = frame;
    const params = fieldsOf(frame.params);
    if (frame.jsonrpc !== "2.0") return fault(id, "a frame says jsonrpc 2.0");
    if (typeof method !== "string") {
      if (id !== undefined) settle(id, frame);
      return;
    }
    if (method === "initialize") {
      initialized = true;
      return answer(id, {
        protocolVersion: 1,
        agentCapabilities: { loadSession: true },
        authMethods: [],
        agentInfo: { name: "OpenCode", version: dialect.agentVersion },
      });
    }
    if (!initialized) return fault(id, "not initialized");
    if (method === "session/new" || method === "session/load")
      return opened(id, method, params);
    if (conversation === null || params.sessionId !== conversation)
      return fault(id, "no such conversation");
    if (method === "session/set_config_option") {
      return answer(id, { configOptions: [] });
    }
    if (method === "session/prompt") {
      if (running !== null) return fault(id, "a turn is already running");
      running = { id, cancelled: false, wake: () => {} };
      mkdirSync(KEPT, { recursive: true });
      writeFileSync(keptPath(conversation), "");
      void turn(running, promptWords(params));
      return;
    }
    if (method === "session/cancel") {
      if (running !== null) {
        running.cancelled = true;
        shell.running?.kill();
        running.wake();
      }
      return;
    }
    return fault(id, `the stand-in does not know ${method}`);
  };

  for await (const line of lines(Bun.stdin.stream())) {
    if (line.trim() !== "") void handle(fieldsOf(JSON.parse(line)));
  }
};

await main();
