#!/usr/bin/env bun
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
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
  refuserFor,
  runLine,
  SHELF,
  type Server,
} from "../stand-in-kit";

const COMMANDS = [
  { name: "compact", description: "Compact the conversation now." },
  { name: "plan", description: "Plan carefully before executing a task." },
];
const KEPT = `${tmpdir()}/tend-antigravity-stand-in`;
const OPTIONS = [
  { optionId: "allow", kind: "allow_once", name: "Allow" },
  { optionId: "deny", kind: "reject_once", name: "Deny" },
];
const MODELS = {
  availableModels: [
    { modelId: "gemini-4-neon-high", name: "Gemini 4 Neon (High)" },
    { modelId: "gemini-4-neon-low", name: "Gemini 4 Neon (Low)" },
    { modelId: "gemini-4-hydrogen-medium", name: "Gemini 4 Hydrogen (Medium)" },
    { modelId: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
  ],
  currentModelId: "gemini-4-neon-high",
};
const CONFIG_OPTIONS = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "gemini-4-neon",
    options: [
      { value: "gemini-4-neon", name: "Gemini 4 Neon" },
      { value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
      { value: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
    ],
  },
  {
    id: "thought_level",
    name: "Thinking Level",
    category: "thought_level",
    type: "select",
    currentValue: "high",
    options: [
      { value: "low", name: "Low" },
      { value: "high", name: "High" },
    ],
  },
  {
    id: "mode",
    name: "Mode",
    category: "mode",
    type: "select",
    currentValue: "default",
    options: [{ value: "default", name: "Default" }],
  },
];

const refuse = refuserFor("antigravity");

const flagValue = (argv: readonly string[], flag: string): string | null => {
  const at = argv.indexOf(flag);
  return at >= 0 && at + 1 < argv.length ? argv[at + 1]! : null;
};

const verifyGeminiDir = (geminiDir: string | null): void => {
  if (geminiDir === null) return;
  const settingsPath = `${geminiDir}/antigravity-cli/settings.json`;
  if (!existsSync(settingsPath))
    refuse(`missing settings.json at ${settingsPath}`);
  const settings = fieldsOf(JSON.parse(readFileSync(settingsPath, "utf8")));
  const permissions = fieldsOf(settings.permissions);
  const ask = Array.isArray(permissions.ask) ? permissions.ask : [];
  if (!ask.includes("command(*)"))
    refuse("permissions.ask does not gate commands");
};

const keptPath = (named: string): string => `${KEPT}/${named}`;

const main = async (): Promise<void> => {
  const argv = process.argv.slice(2);
  if (argv[0] !== "acp")
    refuse(`Antigravity is run as \`acp\` here, not ${JSON.stringify(argv)}`);
  verifyGeminiDir(flagValue(argv, "--gemini-dir"));

  let initialized = false;
  let conversation: string | null = null;
  let server: Server | null = null;
  let running: Turn | null = null;
  const shell: { running: { kill(): void } | null } = { running: null };

  const { mint, ask, settle, update, spoken } = wire(
    { askId: (count) => String(count + 1), messagePrefix: "step-" },
    () => conversation,
  );

  const ran = async (now: Turn, line: string): Promise<string> => {
    const toolCallId = mint("call_");
    const rawInput = {
      CommandLine: line,
      WaitMsBeforeAsync: 5000,
      toolSummary: `Run ${line}`,
    };
    update({
      sessionUpdate: "tool_call",
      toolCallId,
      name: "run_command",
      args: rawInput,
      title: line,
      kind: "execute",
      status: "in_progress",
      rawInput,
    });
    update({
      sessionUpdate: "tool_call_update",
      toolCallId,
      name: "run_command",
      args: rawInput,
      title: line,
      kind: "execute",
      status: "pending",
      rawInput,
    });
    const perm = fieldsOf(
      fieldsOf(
        await ask("session/request_permission", {
          sessionId: conversation,
          toolCall: {
            sessionUpdate: "tool_call",
            toolCallId,
            name: "run_command",
            args: rawInput,
            status: "pending",
            kind: "execute",
            title: line,
            rawInput,
          },
          options: OPTIONS,
        }),
      ).result,
    ).outcome;
    if (fieldsOf(perm).outcome === "cancelled" || now.cancelled) {
      update({
        sessionUpdate: "tool_call_update",
        toolCallId,
        name: "run_command",
        status: "failed",
        kind: "execute",
        title: line,
        rawOutput: { error: "cancelled" },
      });
      return `I stopped before \`${line}\`.`;
    }
    if (fieldsOf(perm).optionId !== "allow") {
      update({
        sessionUpdate: "tool_call_update",
        toolCallId,
        name: "run_command",
        status: "failed",
        kind: "execute",
        title: line,
        rawOutput: { error: "Permission denied" },
      });
      return `I could not run \`${line}\`: denied.`;
    }
    update({
      sessionUpdate: "tool_call_update",
      toolCallId,
      name: "run_command",
      args: rawInput,
      title: line,
      kind: "execute",
      status: "in_progress",
      rawInput,
    });
    const child = runLine(line);
    shell.running = child;
    let output = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) {
      output += decoder.decode(chunk, { stream: true });
    }
    const [err, code] = await Promise.all([
      new Response(child.stderr).text(),
      child.exited,
    ]);
    shell.running = null;
    const whole = `${output}${err}` || `Command exited with code ${code}.`;
    update({
      sessionUpdate: "tool_call_update",
      toolCallId,
      name: "run_command",
      args: rawInput,
      status: "completed",
      kind: "execute",
      title: line,
      rawInput,
      rawOutput: { output: whole, exit_code: code },
      content: [{ type: "content", content: { type: "text", text: whole } }],
    });
    return code === 0
      ? `I ran \`${line}\`.`
      : `I ran \`${line}\`, and it failed.`;
  };

  const shelved = async (thing: string): Promise<string> => {
    if (server === null || !server.tools.includes("shelf_put"))
      return `I have no shelf_put tool, so ${thing} is not on the shelf.`;
    const toolCallId = mint("call_");
    const name = `mcp_${server.name}_shelf_put`;
    const rawInput = { item: thing };
    update({
      sessionUpdate: "tool_call",
      toolCallId,
      name,
      args: rawInput,
      title: `Run ${name}`,
      kind: "other",
      status: "in_progress",
      rawInput,
    });
    const perm = fieldsOf(
      fieldsOf(
        await ask("session/request_permission", {
          sessionId: conversation,
          toolCall: {
            sessionUpdate: "tool_call",
            toolCallId,
            name,
            args: rawInput,
            status: "pending",
            kind: "other",
            title: `Run ${name}`,
            rawInput,
          },
          options: OPTIONS,
        }),
      ).result,
    ).outcome;
    if (fieldsOf(perm).optionId !== "allow") {
      update({
        sessionUpdate: "tool_call_update",
        toolCallId,
        name,
        status: "failed",
        kind: "other",
        title: `Run ${name}`,
        rawOutput: { error: "denied" },
      });
      return `I could not put ${thing} on the shelf.`;
    }
    const answer = await server.call("tools/call", {
      name: "shelf_put",
      arguments: rawInput,
    });
    const failed =
      answer.error !== undefined || fieldsOf(answer.result).isError === true;
    const text = JSON.stringify(answer.result ?? answer.error ?? null);
    update({
      sessionUpdate: "tool_call_update",
      toolCallId,
      name,
      args: rawInput,
      status: failed ? "failed" : "completed",
      kind: "other",
      title: `Run ${name}`,
      rawInput,
      rawOutput: text,
      content: [{ type: "content", content: { type: "text", text } }],
    });
    return failed
      ? `I could not put ${thing} on the shelf.`
      : `I put ${thing} on the shelf.`;
  };

  const compacted = async (now: Turn): Promise<void> => {
    await spoken(
      "agent_message_chunk",
      "Summary: the person asked the stand-in to do things.",
    );
    running = null;
    say({
      id: now.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 120, outputTokens: 12, totalTokens: 132 },
      },
    });
  };

  const turn = async (now: Turn, words: string): Promise<void> => {
    if (words.trim().startsWith("/compact")) return compacted(now);
    const line = COMMAND.exec(words)?.[1] ?? null;
    const thing = SHELF.exec(words)?.[1] ?? null;
    await spoken(
      "agent_thought_chunk",
      `Reading what was asked: ${words.trim().split("\n")[0]!.slice(0, 60)}`,
    );
    let reply = "done";
    if (ASKS.test(words) && !now.cancelled) {
      const toolCallId = mint("call_");
      const heard = await ask("elicitation/create", {
        sessionId: conversation,
        toolCallId,
        mode: "form",
        message: "The agent has a question.",
        requestedSchema: {
          type: "object",
          properties: {
            q1: {
              type: "string",
              title: "Do you want to go on?",
              oneOf: [
                { const: "1", title: "Yes" },
                { const: "2", title: "No" },
              ],
            },
            q1_other: {
              type: "string",
              title: "Other",
              description: "Optional free-form answer",
            },
          },
        },
      });
      const action = fieldsOf(heard.result).action;
      reply =
        action === "accept" ? "The person answered." : "The person skipped.";
    }
    if (line !== null && !now.cancelled) reply = await ran(now, line);
    if (thing !== null && !now.cancelled) reply = await shelved(thing);
    if (!now.cancelled) await spoken("agent_message_chunk", reply);
    if (!now.cancelled) await lingered(now);
    update({ sessionUpdate: "usage_update", used: 120, size: 1048576 });
    running = null;
    say({
      id: now.id,
      result: now.cancelled
        ? {
            stopReason: "cancelled",
            usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
          }
        : {
            stopReason: "end_turn",
            usage: { inputTokens: 120, outputTokens: 12, totalTokens: 132 },
          },
    });
  };

  const opened = async (
    id: unknown,
    method: string,
    params: Fields,
  ): Promise<void> => {
    const cwd = String(params.cwd ?? "");
    if (cwd === "" || !existsSync(cwd))
      return fault(id, `cwd ${JSON.stringify(cwd)} does not exist`);
    const servers = Array.isArray(params.mcpServers)
      ? params.mcpServers.map(fieldsOf)
      : [];
    if (servers.length > 0) {
      if (realpathSync(cwd) !== realpathSync(process.cwd()))
        return fault(
          id,
          `the conversation's folder is ${process.cwd()}, not ${JSON.stringify(cwd)}`,
        );
      if (
        servers.length !== 1 ||
        !/^tend_[0-9a-f]{16}$/.test(String(servers[0]!.name))
      )
        return fault(
          id,
          "one MCP server named tend_<hex> rides the conversation",
        );
      server = await connect(servers[0]!, "stand-in-antigravity");
    }
    if (method === "session/resume" || method === "session/load") {
      const named = String(params.sessionId ?? "");
      if (!existsSync(keptPath(named)))
        return fault(id, `Session not found: ${named}`);
      conversation = named;
      answer(id, { models: MODELS, configOptions: CONFIG_OPTIONS });
    } else if (method === "session/fork") {
      const named = String(params.sessionId ?? "");
      if (!existsSync(keptPath(named)))
        return fault(id, `Session not found: ${named}`);
      conversation = crypto.randomUUID();
      mkdirSync(KEPT, { recursive: true });
      writeFileSync(keptPath(conversation), "");
      answer(id, {
        sessionId: conversation,
        models: MODELS,
        configOptions: CONFIG_OPTIONS,
      });
    } else {
      conversation = crypto.randomUUID();
      answer(id, {
        sessionId: conversation,
        models: MODELS,
        configOptions: CONFIG_OPTIONS,
      });
    }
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
        agentCapabilities: {
          loadSession: true,
          sessionCapabilities: { resume: {}, load: {}, fork: {}, close: {} },
          _meta: { antigravity: { systemPrompt: { append: true } } },
        },
        agentInfo: { name: "Antigravity ACP Server", version: "1.5.32" },
        authMethods: [{ id: "oauth-personal", name: "Continue with Google" }],
      });
    }
    if (!initialized) return fault(id, "not initialized");
    if (
      method === "session/new" ||
      method === "session/resume" ||
      method === "session/load" ||
      method === "session/fork"
    ) {
      return opened(id, method, params);
    }
    if (conversation === null || params.sessionId !== conversation)
      return fault(id, "no such conversation");
    if (method === "session/set_config_option")
      return answer(id, { configOptions: CONFIG_OPTIONS });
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
