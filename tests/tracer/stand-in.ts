#!/usr/bin/env bun
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

import { lines } from "../../packages/programs/src/lines";
import {
  runLine,
  SKILL_ASKED,
  skillFile,
  skillSaid,
} from "../../packages/programs/src/stand-in-kit";

type Flags = {
  readonly listing: boolean;
  readonly mcpConfig: string;
  readonly resume: string | null;
  readonly fork: boolean;
  readonly hooks: readonly Hooked[];
  readonly starts: readonly Hooked[];
  readonly prompts: boolean;
  readonly builtIn: boolean;
  readonly guidance: string;
  readonly plugins: string | null;
};

type Hooked = {
  readonly matcher: RegExp;
  readonly command: string;
  readonly args: readonly string[];
  readonly timeoutMs: number;
  readonly blocks: boolean;
};

type Judged =
  | { readonly kind: "allowed" }
  | { readonly kind: "refused"; readonly why: string };

type Fields = { readonly [key: string]: unknown };

type Server = {
  readonly name: string;
  readonly call: (method: string, params: Fields) => Promise<Fields>;
  readonly tools: () => Promise<readonly string[]>;
  readonly end: () => void;
};

const VERSION = "2.1.300 (Claude Code)";
const SWITCHES = new Set([
  "-p",
  "--verbose",
  "--include-partial-messages",
  "--replay-user-messages",
  "--fork-session",
  "--dangerously-skip-permissions",
  "--no-session-persistence",
  "--safe-mode",
]);
const VALUED = new Set([
  "--add-dir",
  "--agents",
  "--setting-sources",
  "--input-format",
  "--output-format",
  "--append-system-prompt",
  "--mcp-config",
  "--allowedTools",
  "--model",
  "--effort",
  "--resume",
  "--settings",
  "--plugin-dir",
  "--permission-prompt-tool",
  "--tools",
]);
const REQUIRED = [
  "-p",
  "--verbose",
  "--include-partial-messages",
  "--replay-user-messages",
  "--append-system-prompt",
  "--mcp-config",
  "--allowedTools",
];
const LISTING = "--no-session-persistence";
const LISTING_ONLY = [
  "-p",
  "--verbose",
  "--input-format",
  "--output-format",
  "--safe-mode",
  LISTING,
];
const MODELS = [
  {
    value: "default",
    resolvedModel: "stand-in-large",
    displayName: "Default (recommended)",
    description: "Stand-in Large",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
  },
  {
    value: "stand-in-large",
    resolvedModel: "stand-in-large",
    displayName: "Stand-in Large",
    description: "Stand-in Large",
    supportsEffort: true,
    supportedEffortLevels: ["low", "medium", "high"],
  },
  {
    value: "stand-in-small",
    resolvedModel: "stand-in-small",
    displayName: "Stand-in Small",
    description: "Stand-in Small",
  },
];
const SHELF = /^put (.+) on the shelf$/i;
const COMMAND = /\brun (?:the shell command )?`([^`]+)`/i;
const ASK = /^ask the person "([^"]+)"$/i;
const ASKS = /\bask the person\b/i;
const BEFORE_HOOK = /\bbefore the hook\b/i;
const HOOK_ONLY = /\bhook only\b/i;
const NO_HOOK = /\bwithout the hook\b/i;
const PLAN = /^show the person a plan$/i;
const THROUGH_TEND = /^ask through Tend "([^"]+)"$/i;
const GIVE = /^give the person (\/\S+) labelled "([^"]+)"$/i;
const EDIT = /^edit (\/\S+) replacing "([^"]+)" with "([^"]*)"$/i;
const UNOFFERED = /\s+though it is not offered$/i;
const HEARD =
  /^Mail from Tend:\n\n\[tend answer\] [^\n]*\n\d+\. [^\n]* → ([^\n]+)/;
const WAIT = /^wait until stopped$/i;
const WAIT_SILENT = /^wait in silence until stopped$/i;
const WORK = /^work (\d+) rounds, a word every (\d+) ms$/i;
const THINKING =
  "I read the file the person named, then the tests beside it, and I see the change they want touches the reader and the writer both, so I will put the next step on the shelf before I go on and check what the shelf holds after it lands in the store.";
const WORKED =
  "The step is on the shelf, and the next one is the writer, which I read now before I change anything in it.";
const MCP_PROXY_SEARCH = /^search the MCP tools for "([^"]*)"$/i;
const MCP_PROXY_CALL = /^call the MCP tool (\S+) with (\{.*\})$/i;
const NOTICE = "FYI from Tend, to know and consider:";
const TEND_CALL = /^call the Tend tool (\S+) with (\{.*\})$/i;
const SCRIPTED =
  /^draw the scripted page (\S+) in (\S+), whose press "([^"]+)" mails (\S+) "([^"]+)"$/i;
const SCRIPTED_HTML = `<p>Which layout?</p><button id="second">The second</button><script>document.getElementById("second").addEventListener("click", () => tend.tell("The person picked the second layout"))</script>`;

const USAGE = /^say your usage$/i;

const COMPACT = /^compact$/i;

const ASKED_COMPACTION = /^\/compact(\s|$)/;

const STAND_IN_MODEL = "claude-stand-in";

const STAND_IN_SUMMARY = "We put **jam** on the shelf and read the plan.";
const CHECK_ID = /The check's id:\n`+\n(.+)\n/;
const CALL = /The call is [^\n]*\n(`+)\n([\s\S]*?)\n\1\n/;
const ALLOWS = "review-allows";
const COMMANDS = [
  {
    name: "compact",
    description: "Free up context by summarizing the conversation so far",
    argumentHint: "<optional custom summarization instructions>",
  },
  {
    name: "review",
    description: "Review the changes on this branch",
    argumentHint: "",
  },
];
const SUMMARY =
  "This session is being continued from a previous conversation. The summary: the person asked the stand-in to do things.";

const refuse = (why: string): never => {
  process.stderr.write(`stand-in: ${why}\n`);
  process.exit(2);
};

const requestIn = (text: string): string => {
  const whole = text.trim();
  return whole.startsWith(NOTICE)
    ? whole.slice(whole.lastIndexOf("\n\n") + 2)
    : whole;
};

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});

const flagsOf = (args: readonly string[]): Flags => {
  const seen = new Map<string, string>();
  let at = 0;
  while (at < args.length) {
    const flag = args[at] ?? "";
    const value = args[at + 1] ?? null;
    if (SWITCHES.has(flag)) seen.set(flag, "");
    else if (VALUED.has(flag) && value !== null)
      seen.set(flag, seen.get(flag) ?? value);
    else refuse(`Claude Code takes no ${JSON.stringify(flag)} here`);
    at += VALUED.has(flag) ? 2 : 1;
  }
  if (
    seen.has(LISTING) &&
    [...seen.keys()].some((flag) => !LISTING_ONLY.includes(flag))
  )
    refuse(`a run that keeps nothing takes only ${LISTING_ONLY.join(" ")}`);
  for (const flag of seen.has(LISTING) ? LISTING_ONLY : REQUIRED)
    if (!seen.has(flag)) refuse(`${flag} is missing`);
  if (seen.has("--safe-mode") && !seen.has(LISTING))
    refuse("--safe-mode is only for a run that keeps nothing");
  if (
    seen.get("--input-format") !== "stream-json" ||
    seen.get("--output-format") !== "stream-json"
  )
    refuse("input and output are stream-json");
  if (seen.has("--settings") !== seen.has("--dangerously-skip-permissions"))
    refuse("the permission prompts are skipped exactly when a hook is set");
  if (
    seen.has("--permission-prompt-tool") &&
    seen.get("--permission-prompt-tool") !== "stdio"
  )
    refuse("the permission prompt tool is stdio");
  if (seen.has("--tools") && seen.get("--tools") !== "")
    refuse(
      "--tools is given only as the empty list, offering no built-in tool",
    );
  return {
    listing: seen.has(LISTING),
    mcpConfig: seen.get("--mcp-config") ?? "",
    resume: seen.get("--resume") ?? null,
    fork: seen.has("--fork-session"),
    hooks: hooksOf(seen.get("--settings") ?? null, "PreToolUse"),
    starts: hooksOf(seen.get("--settings") ?? null, "SessionStart"),
    prompts: seen.get("--permission-prompt-tool") === "stdio",
    builtIn: !seen.has("--tools"),
    guidance: seen.get("--append-system-prompt") ?? "",
    plugins: seen.get("--plugin-dir") ?? null,
  };
};

const hooksOf = (
  settings: string | null,
  event: "PreToolUse" | "SessionStart",
): readonly Hooked[] => {
  if (settings === null) return [];
  const entries = fieldsOf(fieldsOf(JSON.parse(settings)).hooks)[event];
  return (Array.isArray(entries) ? entries : []).flatMap((entry) => {
    const matcher = new RegExp(String(fieldsOf(entry).matcher ?? ""));
    const hooks = fieldsOf(entry).hooks;
    return (Array.isArray(hooks) ? hooks : []).map((hook): Hooked => {
      const fields = fieldsOf(hook);
      if (
        fields.type !== "command" ||
        typeof fields.command !== "string" ||
        !Array.isArray(fields.args)
      )
        refuse("a hook is a command in exec form, with command and args");
      return {
        matcher,
        command: String(fields.command),
        args: (fields.args as unknown[]).map(String),
        timeoutMs: Number(fields.timeout) * 1000,
        blocks: fields.onFailure === "block",
      };
    });
  });
};

const startsHeard = async (starts: readonly Hooked[]): Promise<void> => {
  for (const { command, args } of starts) {
    const child = Bun.spawn([command, ...args], {
      stdin: "ignore",
      stdout: "pipe",
    });
    say({
      type: "system",
      subtype: "hook_response",
      hook_event: "SessionStart",
      output: await new Response(child.stdout).text(),
    });
  }
};

const failed = (hook: Hooked, why: string): Judged =>
  hook.blocks ? { kind: "refused", why } : { kind: "allowed" };

const ranHook = async (hook: Hooked, stdin: string): Promise<Judged> => {
  let child: ReturnType<typeof Bun.spawn<"pipe", "pipe", "pipe">>;
  try {
    child = Bun.spawn([hook.command, ...hook.args], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      env: process.env,
    });
  } catch (error) {
    return failed(hook, `PreToolUse hook could not start: ${String(error)}`);
  }
  try {
    child.stdin.write(stdin);
    void child.stdin.end();
  } catch {
    return failed(hook, "PreToolUse hook ended before reading input");
  }
  const timer = setTimeout(() => child.kill(), hook.timeoutMs);
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  clearTimeout(timer);
  if (code === 2) return { kind: "refused", why: stderr.trim() };
  if (code !== 0)
    return failed(hook, `PreToolUse hook failed (${code}): ${stderr.trim()}`);
  const decision =
    stdout.trim() === ""
      ? {}
      : fieldsOf(fieldsOf(JSON.parse(stdout)).hookSpecificOutput);
  if (decision.permissionDecision === "deny")
    return {
      kind: "refused",
      why: String(decision.permissionDecisionReason ?? ""),
    };
  return { kind: "allowed" };
};

const judged = async (
  hooks: readonly Hooked[],
  conversation: string,
  tool: string,
  input: Fields,
): Promise<Judged> => {
  const served = /^mcp__(.+?)__/.exec(tool)?.[1];
  const stdin = JSON.stringify({
    session_id: conversation,
    transcript_path: "/stand-in/transcript.jsonl",
    cwd: process.cwd(),
    permission_mode: "bypassPermissions",
    hook_event_name: "PreToolUse",
    tool_name: tool,
    tool_input: input,
    ...(served === undefined
      ? {}
      : { mcp_server: { name: served, source: "dynamic" } }),
  });
  for (const hook of hooks.filter((one) => one.matcher.test(tool))) {
    const one = await ranHook(hook, stdin);
    if (one.kind === "refused") return one;
  }
  return { kind: "allowed" };
};

const say = (frame: Fields): void => {
  process.stdout.write(`${JSON.stringify(frame)}\n`);
};

const expanded = (env: Fields): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).map(([name, value]) => [
      name,
      String(value).replace(
        /\$\{(\w+)\}/g,
        (_, from: string) => process.env[from] ?? "",
      ),
    ]),
  );

const connect = async (config: string): Promise<Server | null> => {
  const servers = Object.entries(
    fieldsOf(fieldsOf(JSON.parse(config)).mcpServers),
  );
  const [name, declared] = servers[0] ?? refuse("--mcp-config names no server");
  const server = fieldsOf(declared);
  const args = Array.isArray(server.args) ? server.args.map(String) : [];
  let child: ReturnType<typeof Bun.spawn<"pipe", "pipe", "ignore">>;
  try {
    child = Bun.spawn([String(server.command), ...args], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "ignore",
      env: { ...process.env, ...expanded(fieldsOf(server.env)) },
    });
  } catch {
    return null;
  }
  const waiting = new Map<number, (answer: Fields) => void>();
  let ids = 0;
  let offered: Promise<readonly string[]> | null = null;
  let closed = false;
  const endAll = (): void => {
    closed = true;
    for (const settle of waiting.values())
      settle({ error: { message: "Tend's MCP server ended" } });
    waiting.clear();
  };
  void (async () => {
    for await (const line of lines(child.stdout)) {
      const answer = fieldsOf(JSON.parse(line));
      if (typeof answer.id === "number") waiting.get(answer.id)?.(answer);
      else if (answer.method === "notifications/tools/list_changed")
        offered = null;
    }
    endAll();
  })().catch(endAll);
  const call = (method: string, params: Fields): Promise<Fields> => {
    if (closed)
      return Promise.resolve({ error: { message: "Tend's MCP server ended" } });
    ids += 1;
    const id = ids;
    const answered = new Promise<Fields>((resolve) => {
      waiting.set(id, resolve);
    });
    try {
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
      );
    } catch {
      waiting.delete(id);
      return Promise.resolve({ error: { message: "Tend's MCP server ended" } });
    }
    return answered;
  };
  const started = await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "stand-in", version: "0" },
  });
  if (started.error !== undefined) return null;
  child.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
  );
  const tools = () =>
    (offered ??= call("tools/list", {}).then((listed) => {
      const tools = fieldsOf(listed.result).tools;
      return (Array.isArray(tools) ? tools : []).map((tool) =>
        String(fieldsOf(tool).name),
      );
    }));
  return { name, call, tools, end: () => child.kill() };
};

const textOf = (frame: Fields): string => {
  const content = fieldsOf(frame.message).content;
  if (typeof content === "string") return content;
  return (Array.isArray(content) ? content : [])
    .map((block) => String(fieldsOf(block).text ?? ""))
    .join("");
};

const answerModels = async (): Promise<void> => {
  for await (const line of lines(Bun.stdin.stream())) {
    const frame = line.trim() === "" ? {} : fieldsOf(JSON.parse(line));
    const initialize =
      frame.type === "control_request" &&
      fieldsOf(frame.request).subtype === "initialize";
    if (frame.type === "control_request")
      say({
        type: "control_response",
        response: {
          subtype: "success",
          request_id: frame.request_id,
          response: initialize ? { commands: [], models: MODELS } : {},
        },
      });
  }
};

const main = async (): Promise<void> => {
  if (process.argv.length === 3 && process.argv[2] === "--version") {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  const flags = flagsOf(process.argv.slice(2));
  if (flags.listing) {
    await answerModels();
    return;
  }
  const conversation =
    flags.resume !== null && !flags.fork ? flags.resume : crypto.randomUUID();
  const record = process.env.TEND_TRACER_RECORD === "1";
  if (record) appendFileSync("conversations", `${conversation}\n`);
  await startsHeard(flags.starts);
  const server = await connect(flags.mcpConfig);
  let items = 0;
  const mint = (prefix: string): string => {
    items += 1;
    return `${prefix}${items}`;
  };
  const tagged = (frame: Fields): Fields => ({
    ...frame,
    session_id: conversation,
    uuid: mint("stand-in-"),
  });
  const streamed = (event: Fields): void =>
    say(tagged({ type: "stream_event", event, parent_tool_use_id: null }));
  let messages = 0;
  const begun = (): string => {
    messages += 1;
    const id = `msg_stand_in_${messages}`;
    streamed({
      type: "message_start",
      message: { id, type: "message", role: "assistant", content: [] },
    });
    return id;
  };
  const BLOCKS = {
    text: {
      start: { type: "text", text: "" },
      delta: "text_delta",
      field: "text",
    },
    thinking: {
      start: { type: "thinking", thinking: "", signature: "" },
      delta: "thinking_delta",
      field: "thinking",
    },
  } as const;
  const pieces = (text: string): readonly string[] =>
    text.match(/\S+\s*|\s+/g) ?? [];
  const opening = async (
    kind: keyof typeof BLOCKS,
    text: string,
    gapMs: number,
  ): Promise<void> => {
    const block = BLOCKS[kind];
    streamed({
      type: "content_block_start",
      index: 0,
      content_block: block.start,
    });
    for (const piece of pieces(text)) {
      if (gapMs > 0) await Bun.sleep(gapMs);
      streamed({
        type: "content_block_delta",
        index: 0,
        delta: { type: block.delta, [block.field]: piece },
      });
    }
  };
  const written = async (
    kind: keyof typeof BLOCKS,
    text: string,
    gapMs: number,
  ): Promise<void> => {
    const id = begun();
    await opening(kind, text, gapMs);
    streamed({ type: "content_block_stop", index: 0 });
    const whole =
      kind === "text"
        ? { type: "text", text }
        : { type: "thinking", thinking: text, signature: "stand-in" };
    say(
      tagged({
        type: "assistant",
        message: { id, role: "assistant", content: [whole] },
      }),
    );
  };
  const init = async (): Promise<void> =>
    say({
      type: "system",
      subtype: "init",
      session_id: conversation,
      mcp_servers:
        server === null ? [] : [{ name: server.name, status: "connected" }],
      tools:
        server === null
          ? []
          : (await server.tools()).map(
              (tool) => `mcp__${server.name}__${tool}`,
            ),
      slash_commands: COMMANDS.map((command) => command.name),
    });
  await init();

  const idsOf = (frame: Fields): readonly string[] =>
    (Array.isArray(frame.uuids) ? frame.uuids : [frame.uuid]).filter(
      (id) => typeof id === "string",
    );
  const lives = (
    frame: Fields,
    state: "started" | "completed" | "cancelled",
  ): void => {
    for (const id of idsOf(frame))
      say({
        ...tagged({ type: "command_lifecycle", state }),
        command_uuid: id,
      });
  };
  const replays = (frame: Fields, message: Fields): void => {
    const ids = idsOf(frame);
    for (const uuid of ids.length === 0 ? [mint("stand-in-")] : ids)
      say({
        ...tagged({
          type: "user",
          message,
          parent_tool_use_id: null,
          isReplay: true,
        }),
        uuid,
      });
  };

  const compacted = async (frame: Fields): Promise<void> => {
    say(tagged({ type: "system", subtype: "status", status: "compacting" }));
    say(
      tagged({
        type: "system",
        subtype: "status",
        status: null,
        compact_result: "success",
      }),
    );
    await init();
    say(
      tagged({
        type: "system",
        subtype: "compact_boundary",
        compact_metadata: { trigger: "manual" },
      }),
    );
    say(
      tagged({
        type: "user",
        message: { role: "user", content: SUMMARY },
        parent_tool_use_id: null,
        isReplay: false,
      }),
    );
    say(
      tagged({
        type: "user",
        message: {
          role: "user",
          content: "<local-command-stdout>Compacted </local-command-stdout>",
        },
        parent_tool_use_id: null,
        isReplay: true,
      }),
    );
    if (idsOf(frame).length > 0)
      replays(frame, {
        role: "user",
        content: "<command-name>/compact</command-name>",
      });
    say({
      type: "result",
      subtype: "success",
      is_error: false,
      session_id: conversation,
      result: "",
      local_command: "compact",
      usage: { input_tokens: 0, output_tokens: 0 },
    });
  };

  const rejected = (id: string, why: string): void => {
    say(
      tagged({
        type: "user",
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: id,
              content: why,
              is_error: true,
            },
          ],
        },
        tool_result_meta: [{ id, permission_decision: { decision: "reject" } }],
      }),
    );
  };

  const shell: { running: { kill(): void } | null } = { running: null };

  const ran = async (line: string): Promise<string> => {
    const id = mint("toolu_stand_in_");
    const input = { command: line, description: "Run what the person asked" };
    say(
      tagged({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "tool_use", id, name: "Bash", input }],
        },
      }),
    );
    const judgment = await judged(flags.hooks, conversation, "Bash", input);
    if (judgment.kind === "refused") {
      rejected(id, judgment.why);
      return `I could not run \`${line}\`: ${judgment.why}`;
    }
    const child = runLine(line);
    shell.running = child;
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    shell.running = null;
    const content = code === 0 ? out : `Exit code ${code}\n${out}${err}`;
    say(
      tagged({
        type: "user",
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: id,
              content,
              is_error: code !== 0,
            },
          ],
        },
        tool_result_meta: [{ id, permission_decision: { decision: "accept" } }],
      }),
    );
    return code === 0
      ? `I ran \`${line}\`.`
      : `I ran \`${line}\`, and it failed.`;
  };

  const edited = async (
    path: string,
    old: string,
    now: string,
  ): Promise<string> => {
    const id = mint("toolu_stand_in_");
    const input = { file_path: path, old_string: old, new_string: now };
    say(
      tagged({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "tool_use", id, name: "Edit", input }],
        },
      }),
    );
    const judgment = await judged(flags.hooks, conversation, "Edit", input);
    if (judgment.kind === "refused") {
      rejected(id, judgment.why);
      return `I could not edit ${path}: ${judgment.why}`;
    }
    const before = readFileSync(path, "utf8");
    const found = before.includes(old);
    if (found) writeFileSync(path, before.replace(old, now));
    const content = found
      ? `The file ${path} has been updated.`
      : `String to replace not found in file.\nString: ${old}`;
    say(
      tagged({
        type: "user",
        message: {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: id, content, is_error: !found },
          ],
        },
        tool_result_meta: [{ id, permission_decision: { decision: "accept" } }],
      }),
    );
    return found ? `I edited ${path}.` : `I could not edit ${path}.`;
  };

  const answers = new Map<string, (response: Fields) => void>();
  let asking: {
    readonly request: string;
    readonly settle: (response: Fields) => void;
  } | null = null;

  const prompted = (
    tool: string,
    input: Fields,
    id: string,
  ): Promise<Fields> => {
    const request = mint("stand-in-ask-");
    const answered = new Promise<Fields>((resolve) => {
      const settle = (response: Fields): void => {
        answers.delete(request);
        if (asking?.request === request) asking = null;
        resolve(response);
      };
      answers.set(request, settle);
      asking = { request, settle };
    });
    say({
      type: "control_request",
      request_id: request,
      request: {
        subtype: "can_use_tool",
        tool_name: tool,
        display_name: tool,
        input,
        tool_use_id: id,
      },
    });
    return answered;
  };

  const answeredWith = (id: string, response: Fields): string => {
    if (response.behavior !== "allow") {
      rejected(id, String(response.message ?? "denied"));
      return `The person said no: ${String(response.message ?? "")}`;
    }
    const answers = fieldsOf(fieldsOf(response.updatedInput).answers);
    const said = Object.entries(answers)
      .map(([question, answer]) => `${question} → ${String(answer)}`)
      .join("; ");
    say(
      tagged({
        type: "user",
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: id,
              content: `The person answered: ${said}`,
              is_error: false,
            },
          ],
        },
        tool_result_meta: [{ id, permission_decision: { decision: "accept" } }],
      }),
    );
    return said === ""
      ? "The person allowed it."
      : `The person answered: ${said}.`;
  };

  const asked = async (question: string, text: string): Promise<string> => {
    const id = mint("toolu_stand_in_");
    const input = {
      questions: [
        {
          question,
          header: "Asked",
          options: [
            { label: "Yes", description: "Go on" },
            { label: "No", description: "Stop" },
          ],
          multiSelect: false,
        },
      ],
    };
    say(
      tagged({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "tool_use", id, name: "AskUserQuestion", input }],
        },
      }),
    );
    const hooked = !NO_HOOK.test(text);
    const prompting = flags.prompts && !HOOK_ONLY.test(text);
    const early =
      prompting && BEFORE_HOOK.test(text)
        ? await prompted("AskUserQuestion", input, id)
        : null;
    const judgment = hooked
      ? await judged(flags.hooks, conversation, "AskUserQuestion", input)
      : { kind: "allowed" as const };
    if (judgment.kind === "refused") {
      rejected(id, judgment.why);
      return `I could not ask the person: ${judgment.why}`;
    }
    if (early !== null) return answeredWith(id, early);
    if (prompting)
      return answeredWith(id, await prompted("AskUserQuestion", input, id));
    say(
      tagged({
        type: "user",
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: id,
              content: "The person answered: Yes",
              is_error: false,
            },
          ],
        },
        tool_result_meta: [{ id, permission_decision: { decision: "accept" } }],
      }),
    );
    return "I asked the person.";
  };

  const planned = async (): Promise<string> => {
    const id = mint("toolu_stand_in_");
    const input = { plan: "1. Read the code.\n2. Change it." };
    say(
      tagged({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "tool_use", id, name: "ExitPlanMode", input }],
        },
      }),
    );
    if (!flags.prompts) return "I had no way to show the plan.";
    return answeredWith(id, await prompted("ExitPlanMode", input, id));
  };

  type Called =
    | { readonly kind: "missing" }
    | { readonly kind: "refused"; readonly why: string }
    | {
        readonly kind: "answered";
        readonly failed: boolean;
        readonly said: Fields;
        readonly text: string;
      };

  const called = async (name: string, input: Fields): Promise<Called> => {
    if (server === null || !(await server.tools()).includes(name))
      return { kind: "missing" };
    const id = mint("toolu_stand_in_");
    const tool = `mcp__${server.name}__${name}`;
    say(
      tagged({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "tool_use", id, name: tool, input }],
        },
      }),
    );
    const judgment = await judged(flags.hooks, conversation, tool, input);
    if (judgment.kind === "refused") {
      rejected(id, judgment.why);
      return { kind: "refused", why: judgment.why };
    }
    const answer = await server.call("tools/call", { name, arguments: input });
    const result = fieldsOf(answer.result);
    const failed = answer.error !== undefined || result.isError === true;
    const content =
      answer.error === undefined
        ? (result.content ?? [])
        : String(fieldsOf(answer.error).message);
    say(
      tagged({
        type: "user",
        message: {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: id, content, is_error: failed },
          ],
        },
        tool_result_meta: [{ id, permission_decision: { decision: "accept" } }],
      }),
    );
    const text = Array.isArray(content)
      ? content.map((block) => String(fieldsOf(block).text ?? "")).join("")
      : String(content);
    return {
      kind: "answered",
      failed,
      said: fieldsOf(result.structuredContent),
      text,
    };
  };

  const shelved = async (thing: string): Promise<string> => {
    const put = await called("shelf_put", { item: thing });
    if (put.kind === "missing")
      return `I have no shelf_put tool, so ${thing} is not on the shelf.`;
    if (put.kind === "refused")
      return `I could not put ${thing} on the shelf: ${put.why}`;
    return put.failed
      ? `I could not put ${thing} on the shelf.`
      : `I put ${thing} on the shelf.`;
  };

  const askedThroughTend = async (question: string): Promise<string> => {
    const options = [
      { label: "Yes", consequence: "Go on", lean: false, whole: null },
      { label: "No", consequence: "Stop", lean: false, whole: null },
    ];
    const raised = await called("messages_ask", {
      argument: { kind: "none" },
      key: question,
      holdsUp: "what the person asked me to do",
      answerWithinMinutes: 60,
      context: "the person asked me to ask",
      questions: [{ question, options }],
      wait: { kind: "blocks" },
    });
    if (raised.kind === "missing")
      return "I have no messages_ask tool, so I asked nothing.";
    if (raised.kind === "refused")
      return `I could not ask through Tend: ${raised.why}`;
    const on = fieldsOf(fieldsOf(raised.said.condition).on);
    const asks = Array.isArray(on.asks) ? on.asks.map(String) : [];
    if (raised.failed || asks.length !== 1)
      return `I could not ask through Tend: ${String(fieldsOf(raised.said.refusal).why ?? JSON.stringify(raised.said))}`;
    return `I asked through Tend (${asks[0]}).`;
  };

  const gave = async (path: string, label: string): Promise<string> => {
    const given = await called("files_give", { path, label });
    if (given.kind === "missing")
      return `I have no files_give tool, so I gave nothing.`;
    if (given.kind === "refused")
      return `I could not give ${path}: ${given.why}`;
    return given.failed
      ? `Tend refused to take ${path}.`
      : `I gave you ${String(fieldsOf(given.said.done).name)}.`;
  };

  const judgedCheck = async (check: string, text: string): Promise<string> => {
    const allows = (CALL.exec(text)?.[2] ?? "").includes(ALLOWS);
    const input = allows
      ? {
          check,
          verdict: "allow",
          reason: `the stand-in reviewer allows a call that says ${ALLOWS}`,
          words: [],
          presses: [],
        }
      : {
          check,
          verdict: "refuse",
          reason: `the stand-in reviewer refuses a call that does not say ${ALLOWS}`,
          words: [],
          presses: [],
        };
    const answered = await called("safety-rules_verdict", input);
    if (answered.kind === "missing")
      return `I have no safety-rules_verdict tool, so ${check} has no verdict.`;
    if (answered.kind === "refused")
      return `I could not answer ${check}: ${answered.why}`;
    return answered.failed
      ? `My verdict on ${check} was refused.`
      : `I answered ${check}: ${input.verdict}.`;
  };

  const searchedMcpProxy = async (query: string): Promise<string> => {
    const searched = await called("mcp_proxy_search", { query });
    if (searched.kind === "missing")
      return "I have no mcp_proxy_search tool, so I searched nothing.";
    if (searched.kind === "refused")
      return `I could not search the MCP tools: ${searched.why}`;
    if (searched.failed)
      return `I could not search the MCP tools: ${String(fieldsOf(searched.said.refusal).why ?? searched.text)}`;
    const tools = fieldsOf(fieldsOf(searched.said.done).found).tools;
    return `I found ${(Array.isArray(tools) ? tools : []).map((tool) => String(fieldsOf(tool).name)).join(", ")}.`;
  };

  const drewScripted = async ([
    ,
    page,
    region,
    label,
    to,
    body,
  ]: RegExpExecArray): Promise<string> => {
    const presses = JSON.stringify([
      {
        label,
        tool: "messages.mail",
        input: { to, body },
        open: [],
        glyph: null,
      },
    ]);
    const drawn = await called("board_scripted", {
      region,
      page,
      html: SCRIPTED_HTML,
      presses,
      tells: true,
    });
    if (drawn.kind === "missing")
      return "I have no board_scripted tool, so I drew nothing.";
    if (drawn.kind === "refused")
      return `I could not draw ${page}: ${drawn.why}`;
    return drawn.failed
      ? `Tend refused ${page}: ${String(fieldsOf(drawn.said.refusal).why ?? drawn.text)}`
      : `I drew ${page} in ${region}.`;
  };

  const calledMcpProxy = async (
    target: string,
    input: string,
  ): Promise<string> => {
    const answered = await called("mcp_proxy_call", {
      target,
      arguments: input,
    });
    if (answered.kind === "missing")
      return "I have no mcp_proxy_call tool, so I called nothing.";
    if (answered.kind === "refused")
      return `The MCP call was refused: ${answered.why}`;
    if (answered.failed)
      return `The MCP call was refused: ${String(fieldsOf(answered.said.refusal).why ?? answered.text)}`;
    return `The MCP tool answered: ${answered.text}`;
  };

  const calledTend = async (call: string, input: string): Promise<string> => {
    const answered = await called(
      call.replace(".", "_"),
      fieldsOf(JSON.parse(input)),
    );
    if (answered.kind === "missing")
      return `I have no ${call} tool, so I called nothing.`;
    if (answered.kind === "refused")
      return `The Tend call was refused: ${answered.why}`;
    const result =
      Object.keys(answered.said).length === 0
        ? answered.text
        : JSON.stringify(answered.said);
    return `Tend answered: ${result}`;
  };

  const replyTo = async (
    text: string,
    request: string,
    thing: string | null,
    line: string | null,
    question: string | null,
  ): Promise<string> => {
    const check = CHECK_ID.exec(text)?.[1] ?? null;
    if (check !== null) return judgedCheck(check, text);
    const heard = HEARD.exec(text)?.[1] ?? null;
    if (heard !== null) return `I heard the answer: ${heard}.`;
    const throughTend = THROUGH_TEND.exec(request)?.[1] ?? null;
    if (throughTend !== null) return askedThroughTend(throughTend);
    const mcpProxySearch = MCP_PROXY_SEARCH.exec(request);
    if (mcpProxySearch !== null) return searchedMcpProxy(mcpProxySearch[1]!);
    const mcpProxyCall = MCP_PROXY_CALL.exec(request);
    if (mcpProxyCall !== null)
      return calledMcpProxy(mcpProxyCall[1]!, mcpProxyCall[2]!);
    const tendCalls = request.split("\n").map((line) => TEND_CALL.exec(line));
    if (tendCalls.every((call) => call !== null)) {
      const answers: string[] = [];
      for (const call of tendCalls)
        answers.push(await calledTend(call[1]!, call[2]!));
      return answers.join("\n");
    }
    const give = GIVE.exec(request);
    if (give !== null) return gave(give[1]!, give[2]!);
    const scripted = SCRIPTED.exec(request);
    if (scripted !== null) return drewScripted(scripted);
    const skill = SKILL_ASKED.exec(request)?.[1] ?? null;
    if (skill !== null)
      return skillSaid(
        skill,
        flags.guidance,
        skillFile(
          flags.builtIn && flags.plugins !== null
            ? `${flags.plugins}/skills/${skill}`
            : null,
        ),
      );
    const offered = flags.builtIn || UNOFFERED.test(request);
    const edit = EDIT.exec(request.replace(UNOFFERED, ""));
    if (edit !== null)
      return offered
        ? edited(edit[1]!, edit[2]!, edit[3]!)
        : `I hold no tool that edits files, so I did not edit ${edit[1]!}.`;
    if (thing !== null) return shelved(thing);
    if (line !== null)
      return offered
        ? ran(line)
        : `I hold no tool that runs commands, so I did not run \`${line}\`.`;
    if (question !== null) return asked(question, text);
    if (PLAN.test(request)) return planned();
    if (ASKS.test(text)) return asked("Go on?", text);
    return `I heard: ${text}`;
  };

  let waiting = false;

  const controlled = (frame: Fields): void => {
    const initialize = fieldsOf(frame.request).subtype === "initialize";
    say({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: frame.request_id,
        response: initialize ? { commands: COMMANDS, models: MODELS } : {},
      },
    });
    if (fieldsOf(frame.request).subtype !== "interrupt") return;
    shell.running?.kill();
    const open = asking;
    if (open !== null) {
      say({ type: "control_cancel_request", request_id: open.request });
      open.settle({ behavior: "deny", message: "The turn was interrupted." });
    }
    if (!waiting) return;
    waiting = false;
    say({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      session_id: conversation,
      usage: { input_tokens: 0, output_tokens: 0 },
    });
    settled();
  };

  const responded = (frame: Fields): void => {
    const response = fieldsOf(frame.response);
    const request =
      typeof response.request_id === "string" ? response.request_id : "";
    answers.get(request)?.(
      response.subtype === "success"
        ? fieldsOf(response.response)
        : { behavior: "deny", message: String(response.error ?? "") },
    );
  };

  const turn = async (frame: Fields): Promise<void> => {
    const text = textOf(frame);
    const request = requestIn(text);
    if (record)
      appendFileSync("prompts-seen", `${JSON.stringify(frame.message)}\n`);
    lives(frame, "started");
    if (ASKED_COMPACTION.test(text.trim())) return compacted(frame);
    replays(frame, fieldsOf(frame.message));
    if (COMPACT.test(request)) {
      say(tagged({ type: "system", subtype: "status", status: "compacting" }));
      say(
        tagged({
          type: "system",
          subtype: "compact_boundary",
          compact_metadata: { trigger: "manual", pre_tokens: 1200 },
        }),
      );
      say(
        tagged({
          type: "user",
          message: { role: "user", content: STAND_IN_SUMMARY },
          parent_tool_use_id: null,
        }),
      );
      say(
        tagged({
          type: "system",
          subtype: "status",
          status: null,
          compact_result: "success",
        }),
      );
      say({
        type: "result",
        subtype: "success",
        is_error: false,
        stop_reason: "end_turn",
        session_id: conversation,
        result: "",
        usage: { input_tokens: 0, output_tokens: 0 },
        total_cost_usd: 0.0512,
      });
      return;
    }
    if (USAGE.test(request)) {
      streamed({
        type: "message_start",
        message: {
          id: "msg_stand_in_usage",
          type: "message",
          role: "assistant",
          content: [],
          model: STAND_IN_MODEL,
          usage: {
            input_tokens: 900,
            cache_creation_input_tokens: 100,
            cache_read_input_tokens: 11_000,
            output_tokens: 1,
          },
        },
      });
      await written("text", "My usage is on the line.", 0);
      say({
        type: "result",
        subtype: "success",
        is_error: false,
        stop_reason: "end_turn",
        session_id: conversation,
        result: "My usage is on the line.",
        usage: { input_tokens: 900, output_tokens: 12 },
        total_cost_usd: 0.0412,
        modelUsage: { [STAND_IN_MODEL]: { contextWindow: 200_000 } },
      });
      return;
    }
    if (WAIT_SILENT.test(request)) {
      waiting = true;
      return;
    }
    if (WAIT.test(request)) {
      waiting = true;
      begun();
      await opening("thinking", "Waiting to be stopped.", 0);
      return;
    }
    const work = WORK.exec(request);
    if (work !== null) {
      const rounds = Number(work[1]);
      for (let round = 1; round <= rounds; round += 1) {
        await written("thinking", THINKING, Number(work[2]));
        await shelved(`round ${round}`);
        await written("text", WORKED, Number(work[2]));
      }
      say({
        type: "result",
        subtype: "success",
        is_error: false,
        stop_reason: "end_turn",
        session_id: conversation,
        result: WORKED,
        usage: { input_tokens: 0, output_tokens: 0 },
      });
      return;
    }
    await written(
      "thinking",
      `Reading what was asked: ${request.split("\n")[0]!.slice(0, 60)}`,
      0,
    );
    const thing = SHELF.exec(request)?.[1] ?? null;
    const line = COMMAND.exec(text)?.[1] ?? null;
    const question = ASK.exec(request)?.[1] ?? null;
    const answered = await replyTo(text, request, thing, line, question);
    const steered =
      line === null && question === null && !ASKS.test(text) ? null : takenIn();
    const reply =
      steered === null ? answered : `${answered} I heard: ${steered}`;
    await written("text", reply, 0);
    say({
      type: "result",
      subtype: "success",
      is_error: false,
      stop_reason: "end_turn",
      session_id: conversation,
      result: reply,
      usage: { input_tokens: 0, output_tokens: 0 },
    });
  };

  const held: Fields[] = [];
  let running = false;

  const merged = (frames: readonly Fields[]): Fields => ({
    type: "user",
    uuids: frames.flatMap(idsOf),
    message: {
      role: "user",
      content: frames.flatMap((one) => {
        const content = fieldsOf(one.message).content;
        return Array.isArray(content)
          ? content
          : [{ type: "text", text: String(content ?? "") }];
      }),
    },
  });

  const takenIn = (): string | null => {
    if (held.length === 0) return null;
    const frame = merged(held.splice(0));
    lives(frame, "started");
    replays(frame, fieldsOf(frame.message));
    return textOf(frame);
  };

  let turns: Promise<void> = Promise.resolve();

  const settled = (): void => {
    if (waiting) return;
    running = false;
    if (held.length > 0) begin(merged(held.splice(0)));
  };

  const begin = (frame: Fields): void => {
    running = true;
    turns = turns
      .then(() => turn(frame))
      .then(() => {
        if (!waiting) lives(frame, "completed");
        settled();
      });
  };

  const cancelsQueued = (frame: Fields): boolean =>
    fieldsOf(frame.request).subtype === "interrupt" &&
    fieldsOf(frame.request).cancel_queued === true;

  for await (const line of lines(Bun.stdin.stream())) {
    const frame = line.trim() === "" ? {} : fieldsOf(JSON.parse(line));
    if (frame.type === "user" && running) held.push(frame);
    if (frame.type === "user" && !running) begin(frame);
    if (frame.type === "control_request" && cancelsQueued(frame))
      for (const one of held.splice(0)) lives(one, "cancelled");
    if (frame.type === "control_request" && asking !== null) controlled(frame);
    if (frame.type === "control_request" && asking === null)
      turns = turns.then(() => controlled(frame));
    if (frame.type === "control_response") responded(frame);
  }
  await turns;
  server?.end();
};

await main();
