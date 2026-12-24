import { tendTool } from "../server";
import { spentBy, type SpentSigns } from "../spent";
import type { At, Fact, Json } from "../../../protocol/src/index";
import { stampOf } from "../../../world/src/index";
import { listedCommands } from "../commands";
import { pairOf, pairsIn, unnumbered, type Pair } from "../edits";
import { contextFact, costFact, modelFact } from "../facts";
import {
  countOf,
  fieldsOf,
  filledTextOf,
  isFields,
  listOf,
  numberOf,
  parsed,
  textOf,
  type Fields,
} from "../fields";
import { ASK_USER_QUESTION } from "./asks";
import { CALLS } from "./hook";
import {
  WindowName,
  callsInCode,
  codeCalls,
  itemOf,
  itemRef,
  shownCall,
  providerReason,
  resumeToken,
  usageIn,
  type Interrupt,
  type ItemKind,
  type ItemOutcome,
  type ItemRef,
  type ModelRefusal,
  type ProgramEvent,
} from "../index";

const AGENTS: readonly string[] = ["Task", "Agent"];

const blocksOf = (frame: Fields): readonly Fields[] =>
  listOf(fieldsOf(frame.message).content).filter(isFields);

const said = (content: unknown): string => {
  const plain = textOf(content);
  if (plain !== null) return plain;
  return listOf(content)
    .flatMap((block) => textOf(fieldsOf(block).text) ?? [])
    .join("\n");
};

const compaction = (frame: Fields): readonly ProgramEvent[] => {
  if (frame.subtype === "compact_boundary")
    return [{ kind: "context-reset", summary: null }];
  if (frame.subtype !== "status") return [];
  if (frame.status === "compacting") return [{ kind: "compacting" }];
  if (frame.compact_result === "failed") return [{ kind: "compaction-failed" }];
  return [];
};

const system = (frame: Fields): readonly ProgramEvent[] => {
  const conversation = textOf(frame.session_id);
  if (frame.subtype === "commands_changed")
    return listedCommands(frame.commands);
  if (frame.subtype === "background_tasks_changed")
    return [
      {
        kind: "background",
        work: listOf(frame.tasks).length > 0 ? "running" : "none",
      },
    ];
  if (frame.subtype !== "init" || conversation === null)
    return compaction(frame);
  return [
    { kind: "resumable", token: resumeToken(conversation) },
    ...listedCommands(frame.slash_commands),
  ];
};

export const messagesReplayed = (line: string): number => {
  const frame = parsed(line);
  if (frame === null || frame.type !== "user" || frame.isReplay !== true)
    return 0;
  return Math.max(
    1,
    blocksOf(frame).filter((block) => block.type === "text").length,
  );
};

export const beginsAnswer = (line: string): boolean => {
  const frame = parsed(line);
  if (frame === null) return false;
  if (typeof frame.parent_tool_use_id === "string") return false;
  if (frame.type === "assistant") return true;
  return (
    frame.type === "stream_event" &&
    fieldsOf(frame.event).type === "message_start"
  );
};

export const isInit = (line: string): boolean => {
  const frame = parsed(line);
  return frame !== null && frame.type === "system" && frame.subtype === "init";
};

export const COMMANDS_REQUEST = "tend-commands";

export const commandsAsked = (): string =>
  JSON.stringify({
    type: "control_request",
    request_id: COMMANDS_REQUEST,
    request: { subtype: "initialize" },
  });

export const commandsAnswer = (line: string): readonly ProgramEvent[] => {
  const frame = parsed(line);
  if (frame === null || frame.type !== "control_response") return [];
  const response = fieldsOf(frame.response);
  if (
    response.request_id !== COMMANDS_REQUEST ||
    response.subtype !== "success"
  )
    return [];
  return listedCommands(fieldsOf(response.response).commands);
};

const rejected = (frame: Fields, id: string): boolean =>
  listOf(frame.tool_result_meta).some((meta) => {
    const fields = fieldsOf(meta);
    return (
      fields.id === id &&
      fieldsOf(fields.permission_decision).decision === "reject"
    );
  });

const outcomeOf = (frame: Fields, id: string, block: Fields): ItemOutcome => {
  if (rejected(frame, id)) return { kind: "blocked", why: said(block.content) };
  if (block.is_error === true)
    return { kind: "failed", why: said(block.content) };
  return { kind: "done" };
};

const REPORTED_CALLS = /\n\ntool calls: ([^\n]+?)(?:<\/tool_use_error>)?$/;

const COUNTED = /^(.+) ×(\d+)$/;

const reportedCalls = (
  item: ItemRef,
  output: string,
): readonly ProgramEvent[] => {
  const listed = REPORTED_CALLS.exec(output)?.[1];
  if (listed === undefined) return [];
  const calls = listed.split(", ").flatMap((one) => {
    const counted = COUNTED.exec(one);
    return counted === null
      ? [one]
      : Array.from({ length: Number(counted[2]) }, () => counted[1]!);
  });
  return [
    {
      kind: "inner-calls",
      item,
      calls: calls.map((tool) => ({ tool, given: null })),
      from: "ran",
    },
  ];
};

const hunkOf = (hunk: unknown): string | null => {
  const read = fieldsOf(hunk);
  const counts = [
    read.oldStart,
    read.oldLines,
    read.newStart,
    read.newLines,
  ].map(countOf);
  const lines = listOf(read.lines);
  if (
    counts.some((count) => count === null) ||
    !lines.every((line) => typeof line === "string")
  )
    return null;
  const [oldStart, oldLines, newStart, newLines] = counts;
  return [
    `@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`,
    ...lines,
  ].join("\n");
};

const patched = (
  frame: Fields,
  item: ItemRef,
  block: Fields,
): readonly ProgramEvent[] => {
  const result = fieldsOf(frame.tool_use_result);
  const path = textOf(result.filePath);
  const hunks = listOf(result.structuredPatch).map(hunkOf);
  const one =
    blocksOf(frame).filter((each) => each.type === "tool_result").length === 1;
  if (
    !one ||
    block.is_error === true ||
    path === null ||
    hunks.length === 0 ||
    hunks.some((hunk) => hunk === null)
  )
    return [];
  return [
    {
      kind: "tool-edits",
      item,
      edits: [{ kind: "numbered", path, diff: hunks.join("\n") }],
    },
  ];
};

const closed = (frame: Fields, block: Fields): readonly ProgramEvent[] => {
  const id = textOf(block.tool_use_id);
  if (block.type !== "tool_result" || id === null) return [];
  const item = itemRef(id);
  const output = said(block.content);
  return [
    ...reportedCalls(item, output),
    ...patched(frame, item, block),
    { kind: "tool-output", item, output: { kind: "whole", text: output } },
    { kind: "item-closed", item, outcome: outcomeOf(frame, id, block) },
  ];
};

const user = (frame: Fields): readonly ProgramEvent[] => {
  const results = blocksOf(frame).flatMap((block) => closed(frame, block));
  if (results.length === 0 && frame.isReplay === true)
    return [{ kind: "turn-started" }];
  return results;
};

const what = (name: string, input: Fields, given: unknown): ItemKind => {
  const tool = tendTool(name);
  if (tool !== null) return { kind: "tool", tool };
  if (name === ASK_USER_QUESTION) return { kind: "asked" };
  if (AGENTS.includes(name))
    return {
      kind: "agent",
      name: textOf(input.description) ?? textOf(input.subagent_type) ?? name,
    };
  return shownCall(CALLS, name, (given ?? null) as Json);
};

const EDITS: Readonly<
  Record<string, (input: Fields) => readonly Pair[] | null>
> = {
  Edit: (input) => {
    const pair = pairOf(input, "old_string", "new_string");
    return pair === null ? null : [pair];
  },
  MultiEdit: (input) => pairsIn(input.edits, "old_string", "new_string"),
  Write: (input) => {
    const pair = pairOf(input, "", "content");
    return pair === null ? null : [pair];
  },
};

const editsOf = (
  item: ItemRef,
  name: string,
  input: Fields,
): readonly ProgramEvent[] => {
  const path = textOf(input.file_path);
  const pairs = Object.hasOwn(EDITS, name) ? EDITS[name]!(input) : null;
  return path === null || pairs === null
    ? []
    : [{ kind: "tool-edits", item, edits: [unnumbered(path, pairs)] }];
};

const opened = (block: Fields): readonly ProgramEvent[] => {
  const id = textOf(block.id);
  const name = textOf(block.name);
  if (block.type !== "tool_use" || id === null || name === null) return [];
  const item = itemRef(id);
  const input = fieldsOf(block.input);
  const asked: readonly ProgramEvent[] =
    block.input === undefined
      ? []
      : [{ kind: "tool-input", item, input: block.input as Json }];
  const shown = what(name, input, block.input);
  return [
    { kind: "item-opened", item, what: shown },
    ...asked,
    ...codeCalls(item, shown, block.input),
    ...editsOf(item, name, input),
  ];
};

const spoken = (
  item: ItemRef,
  kind: "message" | "thinking",
  text: string,
): readonly ProgramEvent[] => [
  { kind: "item-opened", item, what: { kind } },
  { kind: "text-delta", item, text },
  { kind: "item-closed", item, outcome: { kind: "done" } },
];

const joined = (
  blocks: readonly Fields[],
  type: string,
  field: string,
): string =>
  blocks
    .flatMap((block) =>
      block.type === type ? (textOf(block[field]) ?? []) : [],
    )
    .join("");

const assistant = (frame: Fields): readonly ProgramEvent[] => {
  const blocks = blocksOf(frame);
  const words = joined(blocks, "text", "text");
  const thought = joined(blocks, "thinking", "thinking");
  const uuid = textOf(frame.uuid);
  const message = textOf(fieldsOf(frame.message).id);
  const thinkingRef = words === "" ? uuid : message;
  const thinking =
    thought === "" || thinkingRef === null
      ? []
      : spoken(itemRef(thinkingRef), "thinking", thought);
  const said =
    words === "" || uuid === null
      ? []
      : spoken(itemRef(uuid), "message", words);
  return [...thinking, ...said, ...blocks.flatMap(opened)];
};

const result = (frame: Fields): readonly ProgramEvent[] => {
  return [
    ...usageIn(fieldsOf(frame.usage), "input_tokens", "output_tokens"),
    { kind: "turn-ended" },
  ];
};

export const translate = (line: string): readonly ProgramEvent[] => {
  const frame = parsed(line);
  if (frame === null) return [];
  if (frame.type === "system") return system(frame);
  if (frame.type === "user") return user(frame);
  if (frame.type === "assistant") return assistant(frame);
  if (frame.type === "result") return result(frame);
  return [];
};

const PART_KINDS: Readonly<Record<string, "message" | "thinking">> = {
  text: "message",
  thinking: "thinking",
};

const DELTA_FIELDS: Readonly<Record<string, string>> = {
  text_delta: "text",
  thinking_delta: "thinking",
};

const isWords = (event: ProgramEvent): boolean =>
  event.kind === "item-opened" &&
  (event.what.kind === "message" || event.what.kind === "thinking");

const UNNAMED = WindowName.spelled("usage");

const LATEST_EPOCH_SECONDS = 8_640_000_000_000;

const EXPIRED_SIGN_IN =
  /\bNot logged in\b|\bLogin expired\b|\bOAuth (?:access )?token (?:has )?(?:been )?(?:revoked|expired)\b|\bOAuth session expired\b|\bAuthentication required · Sign in again\b|\bInvalid bearer token\b/;

const MODEL_MISSING =
  /API Error: 404\b|not_found_error|issue with the selected model|model[\s\S]{0,80}?(?:not found|does not exist|may not exist)/i;

const OVERLOADED = /overloaded_error/;

const UPSTREAM_DOWN = /API Error: 5\d\d\b/;

const LOCAL_ECHO =
  /^\s*<(command-name|local-command-stdout|local-command-stderr|local-command-caveat)>/;

const contextOf = (usage: Fields): number =>
  (countOf(usage.input_tokens) ?? 0) +
  (countOf(usage.cache_creation_input_tokens) ?? 0) +
  (countOf(usage.cache_read_input_tokens) ?? 0);

const CACHE_KEPT_MS: readonly (readonly [string, number])[] = [
  ["ephemeral_5m_input_tokens", 5 * 60_000],
  ["ephemeral_1h_input_tokens", 60 * 60_000],
];

const cacheKept = (usage: Fields): readonly ProgramEvent[] => {
  if (usage.cache_creation === undefined) return [];
  const made = fieldsOf(usage.cache_creation);
  return [
    {
      kind: "cache-kept",
      forMs:
        CACHE_KEPT_MS.find(([field]) => (countOf(made[field]) ?? 0) > 0)?.[1] ??
        null,
    },
  ];
};

const resetOf = (seconds: number | null): At | null =>
  seconds === null || Math.abs(seconds) > LATEST_EPOCH_SECONDS
    ? null
    : stampOf(seconds * 1000);

const windowOf = (said: unknown): WindowName => {
  const named = typeof said === "string" ? WindowName.parse(said) : null;
  return named === null || named.kind === "refused" ? UNNAMED : named.id;
};

const troubleOf = (error: unknown, text: string): ModelRefusal | null => {
  if (error === "authentication_failed" || EXPIRED_SIGN_IN.test(text))
    return { kind: "signed-out" };
  if (MODEL_MISSING.test(text)) return { kind: "server-error" };
  if (OVERLOADED.test(text)) return { kind: "overloaded" };
  if (error === "server_error" || UPSTREAM_DOWN.test(text))
    return { kind: "server-error" };
  return null;
};

const errorText = (frame: Fields): string =>
  said(fieldsOf(frame.message).content) || (textOf(frame.error) ?? "");

const failedResultText = (frame: Fields): string | null => {
  if (
    frame.is_error !== true ||
    frame.subtype === "success" ||
    (textOf(frame.terminal_reason) ?? "").startsWith("aborted")
  )
    return null;
  const errors = listOf(frame.errors).flatMap((error) => textOf(error) ?? []);
  return errors.length > 0 ? errors.join("\n") : (textOf(frame.result) ?? "");
};

const isSummary = (frame: Fields): boolean => {
  const content = fieldsOf(frame.message).content;
  return (
    frame.type === "user" &&
    typeof content === "string" &&
    !LOCAL_ECHO.test(content)
  );
};

const CODE_BEGINS = /"code"\s*:\s*"/;

const escapeWidth = (text: string, at: number): number =>
  text[at + 1] === "u" ? 6 : 2;

const stringSoFar = (text: string): string => {
  let end = 0;
  while (end < text.length && text[end] !== '"') {
    const width = text[end] === "\\" ? escapeWidth(text, end) : 1;
    if (end + width > text.length) break;
    end += width;
  }
  return text.slice(0, end);
};

const codeSoFar = (json: string): string | null => {
  const begins = CODE_BEGINS.exec(json);
  if (begins === null) return null;
  try {
    const code: unknown = JSON.parse(
      `"${stringSoFar(json.slice(begins.index + begins[0].length))}"`,
    );
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
};

type Writing = {
  readonly item: ItemRef;
  json: string;
  calls: string;
  lines: number;
};

export type Follow = (line: string) => readonly ProgramEvent[];

const backgroundTasks = () => {
  const active = new Set<string>();
  const started = (id: string | null): readonly ProgramEvent[] => {
    if (!id) return [];
    const running = active.size > 0;
    active.add(id);
    return running ? [] : [{ kind: "background", work: "running" }];
  };
  return (frame: Fields): readonly ProgramEvent[] => {
    if (frame.isReplay === true) return [];
    if (frame.type === "user") {
      const result = fieldsOf(frame.tool_use_result);
      return started(
        textOf(result.backgroundTaskId) ??
          (result.status === "async_launched" ? textOf(result.agentId) : null),
      );
    }
    if (frame.type !== "system") return [];
    if (frame.subtype === "background_tasks_changed") {
      active.clear();
      for (const task of listOf(frame.tasks)) {
        const fields = fieldsOf(task);
        started(textOf(fields.id) ?? textOf(fields.task_id));
      }
      return [];
    }
    const id = textOf(frame.task_id);
    if (id === null) return [];
    if (frame.subtype === "task_started") return started(id);
    const finished =
      frame.subtype === "task_updated" &&
      ["completed", "failed", "stopped"].includes(
        textOf(fieldsOf(frame.patch).status) ?? "",
      );
    if (frame.subtype !== "task_notification" && !finished) return [];
    return active.delete(id) && active.size === 0
      ? [{ kind: "background", work: "none" }]
      : [];
  };
};

const READ_IN_A_TURN: readonly unknown[] = ["completed", "failed"];

const endsATaskToRead = (frame: Fields): boolean =>
  READ_IN_A_TURN.includes(
    frame.subtype === "task_updated"
      ? fieldsOf(frame.patch).status
      : frame.status,
  );

// Claude Code reads a background task's end in a turn it starts itself, so the work is over only once its session is idle. A version that says no session state is taken at its task events.
const restingOnceIdle = () => {
  let session: "unsaid" | "running" | "idle" = "unsaid";
  let unread = false;
  let ended: readonly ProgramEvent[] = [];

  const release = (): readonly ProgramEvent[] => {
    const held = ended;
    ended = [];
    return held;
  };

  const idle = (): readonly ProgramEvent[] => {
    const over: readonly ProgramEvent[] = unread
      ? [{ kind: "background", work: "none" }]
      : [];
    unread = false;
    return [...over, ...release()];
  };

  const passes = (frame: Fields, event: ProgramEvent): boolean => {
    if (event.kind === "background") {
      unread =
        event.work === "none" &&
        (unread || session === "running" || endsATaskToRead(frame));
      return !unread;
    }
    if (event.kind !== "turn-ended" || !unread) return true;
    ended = [event];
    return false;
  };

  return (
    frame: Fields,
    read: readonly ProgramEvent[],
  ): readonly ProgramEvent[] => {
    if (frame.type === "system" && frame.subtype === "session_state_changed") {
      session = frame.state === "idle" ? "idle" : "running";
      return session === "idle" ? idle() : read;
    }
    if (session === "unsaid") return read;
    const goesOn = frame.type === "system" && frame.subtype === "init";
    return [
      ...(goesOn ? release() : []),
      ...read.filter((event) => passes(frame, event)),
    ];
  };
};

export const following = (spent: SpentSigns): Follow => {
  const tasks = backgroundTasks();
  const resting = restingOnceIdle();
  let message: string | null = null;
  const streamed = new Set<string>();
  const parts = new Map<number, ItemRef>();
  const writing = new Map<number, Writing>();
  const windows = new Map<string, number>();
  let tokens: number | null = null;
  let model: string | null = null;
  let refusal: ModelRefusal | null = null;
  let refusedWith: string | null = null;
  let boundary = false;

  const counted = (usage: Fields): void => {
    const context = contextOf(usage);
    if (context > 0) tokens = context;
  };

  const reported = (said: Fields): readonly ProgramEvent[] => {
    const name = filledTextOf(said.model);
    if (name === null || name === "<synthetic>" || name === model) return [];
    model = name;
    return [{ kind: "facts", facts: [modelFact(name)] }];
  };

  const factsOf = (cost: number | null): readonly Fact[] => {
    const window = model === null ? null : (windows.get(model) ?? null);
    const counts = [
      ...(tokens === null ? [] : [contextFact(tokens, window)]),
      ...(cost === null ? [] : [costFact(cost)]),
    ];
    return model === null || counts.length === 0
      ? counts
      : [modelFact(model), ...counts];
  };

  const limited = (frame: Fields): readonly ProgramEvent[] => {
    const info = fieldsOf(frame.rate_limit_info);
    const utilization = numberOf(info.utilization);
    if (info.status === "allowed_warning")
      return utilization === null
        ? []
        : [
            {
              kind: "limit-warning",
              window: windowOf(info.rateLimitType),
              utilization,
              resets: resetOf(numberOf(info.resetsAt)),
            },
          ];
    if (info.status !== "rejected") return [];
    refusal = {
      kind: "spent",
      window: windowOf(info.rateLimitType),
      resets: resetOf(numberOf(info.resetsAt)),
      reason: refusal?.kind === "spent" ? refusal.reason : null,
    };
    return [];
  };

  const limitOf = (frame: Fields, text: string): ModelRefusal | null => {
    const signed = spentBy(spent(), text);
    if (signed !== null) return signed;
    if (frame.error !== "rate_limit") return null;
    const reason = providerReason(text);
    return refusal?.kind === "spent"
      ? { ...refusal, reason }
      : { kind: "spent", window: UNNAMED, resets: null, reason };
  };

  const erred = (frame: Fields): boolean => {
    const text = errorText(frame);
    const limit = limitOf(frame, text);
    if (limit === null) {
      refusal ??= troubleOf(frame.error, text);
      return false;
    }
    refusal = limit;
    refusedWith = text.trim() === "" ? null : text.trim();
    return true;
  };

  const ending = (
    frame: Fields,
    read: readonly ProgramEvent[],
  ): readonly ProgramEvent[] => {
    const failed = failedResultText(frame);
    if (failed !== null && refusal === null && EXPIRED_SIGN_IN.test(failed))
      refusal = { kind: "signed-out" };
    if (refusal === null && frame.stop_reason === "refusal")
      refusal = { kind: "content-refused" };
    for (const [named, usage] of Object.entries(fieldsOf(frame.modelUsage))) {
      const window = countOf(fieldsOf(usage).contextWindow);
      if (window !== null) windows.set(named, window);
    }
    const facts = factsOf(numberOf(frame.total_cost_usd));
    const refused: readonly ProgramEvent[] =
      refusal === null
        ? []
        : [{ kind: "model-refused", refusal, said: refusedWith }];
    refusal = null;
    refusedWith = null;
    return [
      ...read.filter((event) => event.kind !== "turn-ended"),
      ...(facts.length === 0 ? [] : [{ kind: "facts", facts } as const]),
      ...refused,
      { kind: "turn-ended" },
    ];
  };

  const programStarted = (
    index: number,
    block: Fields,
  ): readonly ProgramEvent[] => {
    const id = textOf(block.id);
    const name = textOf(block.name);
    if (id === null || name === null) return [];
    const shown = what(name, {}, {});
    if (shown.kind !== "call" || shown.does !== "codemode") return [];
    const item = itemRef(id);
    writing.set(index, { item, json: "", calls: "[]", lines: 0 });
    return [{ kind: "item-opened", item, what: shown }];
  };

  const programGrown = (
    index: number,
    delta: Fields,
  ): readonly ProgramEvent[] => {
    const written = writing.get(index);
    const piece = textOf(delta.partial_json);
    if (written === undefined || piece === null) return [];
    written.json += piece;
    const code = codeSoFar(written.json);
    if (code === null) return [];
    const calls = callsInCode(code);
    const said = JSON.stringify(calls);
    const grew: readonly ProgramEvent[] =
      said === written.calls
        ? []
        : [{ kind: "inner-calls", item: written.item, calls, from: "code" }];
    written.calls = said;
    const lines = code.split("\n").length;
    const input: readonly ProgramEvent[] =
      lines === written.lines
        ? []
        : [{ kind: "tool-input", item: written.item, input: { code } }];
    written.lines = lines;
    return [...input, ...grew];
  };

  const started = (index: number, block: Fields): readonly ProgramEvent[] => {
    if (block.type === "tool_use") return programStarted(index, block);
    const kind = PART_KINDS[textOf(block.type) ?? ""];
    if (kind === undefined || message === null) return [];
    const item = itemRef(`${message}.${index}`);
    parts.set(index, item);
    const first = textOf(block.text) ?? textOf(block.thinking) ?? "";
    return [
      { kind: "item-opened", item, what: { kind } },
      ...(first === ""
        ? []
        : [{ kind: "text-delta", item, text: first } as const]),
    ];
  };

  const grown = (index: number, delta: Fields): readonly ProgramEvent[] => {
    if (delta.type === "input_json_delta") return programGrown(index, delta);
    const item = parts.get(index);
    const field = DELTA_FIELDS[textOf(delta.type) ?? ""];
    const text = field === undefined ? null : textOf(delta[field]);
    return item === undefined || text === null || text === ""
      ? []
      : [{ kind: "text-delta", item, text }];
  };

  const stopped = (index: number): readonly ProgramEvent[] => {
    writing.delete(index);
    const item = parts.get(index);
    if (item === undefined) return [];
    parts.delete(index);
    return [{ kind: "item-closed", item, outcome: { kind: "done" } }];
  };

  const stream = (event: Fields): readonly ProgramEvent[] => {
    const index = countOf(event.index);
    if (event.type === "message_delta") counted(fieldsOf(event.usage));
    if (event.type === "message_start") {
      const started = fieldsOf(event.message);
      const usage = fieldsOf(started.usage);
      counted(usage);
      message = textOf(started.id);
      if (message !== null) streamed.add(message);
      parts.clear();
      writing.clear();
      return [...reported(started), ...cacheKept(usage)];
    }
    if (index === null) return [];
    if (event.type === "content_block_start")
      return started(index, fieldsOf(event.content_block));
    if (event.type === "content_block_delta")
      return grown(index, fieldsOf(event.delta));
    if (event.type === "content_block_stop") return stopped(index);
    return [];
  };

  const heard = (frame: Fields, line: string): readonly ProgramEvent[] => {
    if (frame.type === "stream_event")
      return typeof frame.parent_tool_use_id === "string"
        ? []
        : stream(fieldsOf(frame.event));
    if (frame.type === "rate_limit_event") return limited(frame);
    const failed =
      frame.type === "assistant" &&
      (frame.is_api_error_message === true || typeof frame.error === "string");
    const refusing = failed && erred(frame);
    const read = refusing
      ? translate(line).filter((event) => itemOf(event) === null)
      : translate(line);
    if (frame.type === "result") return ending(frame, read);
    if (frame.type !== "assistant") return read;
    const assistant = fieldsOf(frame.message);
    const id = textOf(assistant.id);
    const replay = id !== null && streamed.has(id);
    const report =
      failed ||
      typeof frame.parent_tool_use_id === "string" ||
      (replay && id !== message)
        ? []
        : reported(assistant);
    if (!replay) return [...report, ...read];
    const said = new Set(
      read.filter(isWords).flatMap((event) => itemOf(event) ?? []),
    );
    return [
      ...report,
      ...read.filter((event) => !said.has(itemOf(event) ?? itemRef(""))),
    ];
  };

  return (line) => {
    const frame = parsed(line);
    if (frame === null) return [];
    const after = boundary;
    boundary = false;
    if (after && isSummary(frame))
      return [
        {
          kind: "context-reset",
          summary: textOf(fieldsOf(frame.message).content),
        },
      ];
    const read = resting(frame, [...tasks(frame), ...heard(frame, line)]);
    boundary = read.some((event) => event.kind === "context-reset");
    const told: readonly ProgramEvent[] = after
      ? [{ kind: "context-reset", summary: null }]
      : [];
    return [...told, ...read.filter((event) => event.kind !== "context-reset")];
  };
};

export type StopAnswer = {
  readonly request: string;
  readonly interrupt: Interrupt;
};

export const stopAnswer = (line: string): StopAnswer | null => {
  const frame = parsed(line);
  if (frame === null || frame.type !== "control_response") return null;
  const response = fieldsOf(frame.response);
  const request = textOf(response.request_id);
  if (request === null) return null;
  if (response.subtype === "success")
    return { request, interrupt: { kind: "accepted" } };
  const why = textOf(response.error) ?? "no reason given";
  return {
    request,
    interrupt: {
      kind: "refused",
      why: `Claude Code would not interrupt its turn: ${why}`,
    },
  };
};
